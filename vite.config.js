import { execSync } from "node:child_process";
import { createReadStream, existsSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv } from "vite";
import { visualizer } from "rollup-plugin-visualizer";
import { VitePWA } from "vite-plugin-pwa";

// What the bottom of Settings says, so a refresh shows which build is running:
// package.json's version, the commit it was built from (Vercel names it; locally
// git does) and when it was built.
function appVersion() {
	const { version } = JSON.parse(readFileSync("package.json", "utf8"));
	let commit = process.env.VERCEL_GIT_COMMIT_SHA || "";
	if (!commit) {
		try {
			commit = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
		} catch {}
	}
	return { version, commit: commit.slice(0, 7), builtAt: new Date().toISOString() };
}

// `vite` alone does not run Vercel functions, so in dev the Google sign-in
// return (POST /api/google-token) and link cards (POST /api/article,
// /api/firecrawl, /api/summarize), video transcripts (/api/transcript) and PDFs read as Markdown (/api/marker) would
// 404. Serve the same handlers here, with GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET / FIRECRAWL_API_KEY / GEMINI_API_KEY / DATALAB_API_KEY from the
// gitignored .env. The secrets stay in this Node process; only VITE_* vars
// reach the browser.
function vercelDevApi() {
	return {
		name: "vercel-dev-api",
		apply: "serve",
		configureServer(server) {
			const env = loadEnv(server.config.mode, process.cwd(), ["GOOGLE_", "FIRECRAWL_", "GEMINI_", "DATALAB_", "FEELINGS_", "UPSTASH_", "AI_", "API_"]);
			for (const [k, v] of Object.entries(env)) process.env[k] ??= v;
			for (const name of ["google-token", "article", "firecrawl", "summarize", "feelings", "surprise", "marker", "transcript"]) {
				server.middlewares.use(`/api/${name}`, async (req, res) => {
					// /api/marker reads the PDF's bytes itself, so its body is passed on untouched.
					if (name !== "marker") {
						let raw = "";
						for await (const chunk of req) raw += chunk;
						req.body = raw;
					}
					// A second dev server on another port (vite --port 8081) speaks for the usual one.
					for (const h of ["origin", "referer"]) {
						if (/^http:\/\/localhost:\d+/.test(req.headers[h] || "")) req.headers[h] = req.headers[h].replace(/^http:\/\/localhost:\d+/, "http://localhost:8080");
					}
					// The small slice of Vercel's response helpers the handlers use.
					res.status = (code) => ((res.statusCode = code), res);
					res.json = (data) => {
						res.setHeader("Content-Type", "application/json");
						res.end(JSON.stringify(data));
					};
					const { default: handler } = await server.ssrLoadModule(`/api/${name}.js`);
					await handler(req, res);
				});
			}
			// The Extensions API and the MCP server, at the addresses vercel.json
			// gives them on the live site. Each reads its own body.
			const serve = async (name, req, res, query) => {
				for (const h of ["origin", "referer"]) {
					if (/^http:\/\/localhost:\d+/.test(req.headers[h] || "")) req.headers[h] = req.headers[h].replace(/^http:\/\/localhost:\d+/, "http://localhost:8080");
				}
				const own = (req.url || "").split("?")[1] || "";
				req.url = `/api/${name}?${[query, own].filter(Boolean).join("&")}`;
				const { default: handler } = await server.ssrLoadModule(`/api/${name}.js`);
				await handler(req, res);
			};
			server.middlewares.use((req, res, next) => {
				const path = (req.url || "").split("?")[0];
				if (path === "/api") {
					// The reference page (docs/api.md), as /api on the live site.
					req.url = "/api-docs.html";
					return next();
				}
				if (path.startsWith("/api/v1/") || path === "/api/v1") return serve("v1", req, res, `path=${encodeURIComponent(path.slice(8))}`);
				if (path === "/mcp" || path === "/api/mcp") return serve("mcp", req, res, "");
				if (path.startsWith("/.well-known/oauth-protected-resource")) return serve("mcp", req, res, "op=resource");
				if (path.startsWith("/.well-known/oauth-authorization-server")) return serve("mcp", req, res, "op=metadata");
				if (path === "/oauth/register") return serve("mcp", req, res, "op=register");
				if (path === "/oauth/token") return serve("mcp", req, res, "op=token");
				next();
			});
			// What another app shares when the service worker isn't there to catch it
			// (vercel.json rewrites /share-target the same way). It reads the
			// multipart body itself, so it's passed on untouched.
			server.middlewares.use("/share-target", async (req, res, next) => {
				if (req.method !== "POST") return next();
				const { default: handler } = await server.ssrLoadModule("/api/share-target.js");
				await handler(req, res);
			});
		},
	};
}

// Same Space's AI engine (ONNX Runtime): served from the app's own site at
// /space/ort/, since the app's security rules only run scripts from here.
// In dev straight from node_modules; in a build copied into dist/. Never in
// the service worker's precache (globIgnores below): it's 14 MB, and only
// people who turn Same Space on, or send a recording to the AI, download it
// (services/ai-engine.js).
const ORT_DIR = "node_modules/onnxruntime-web/dist";
const ORT_FILES = ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];
function spaceEngine() {
	return {
		name: "space-engine",
		configureServer(server) {
			server.middlewares.use("/space/ort/", (req, res, next) => {
				const name = (req.url || "").split("?")[0].replace(/^\//, "");
				if (!ORT_FILES.includes(name)) return next();
				res.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : "text/javascript");
				createReadStream(join(ORT_DIR, name)).pipe(res);
			});
		},
		generateBundle() {
			for (const name of ORT_FILES) this.emitFile({ type: "asset", fileName: `space/ort/${name}`, source: readFileSync(join(ORT_DIR, name)) });
		},
		// The engine's library also brings its 27 MB WebGPU build along, which
		// the app never asks for (the worker hands it the one above): left out.
		closeBundle() {
			const dir = "dist/build";
			if (!existsSync(dir)) return;
			for (const f of readdirSync(dir)) if (/^ort-wasm-.*\.wasm$/.test(f)) unlinkSync(join(dir, f));
		},
	};
}

export default defineConfig({
	define: { __APP_VERSION__: JSON.stringify(appVersion()) },
	// Port 8080 matches the "Authorized JavaScript origin" on the Google OAuth client.
	server: { port: 8080, strictPort: true },
	preview: { port: 8080, strictPort: true },
	// Hashed bundles go to dist/build/ so they never collide with public/assets/.
	// privacy.html is a real page of its own, so it's built alongside the app;
	// so is api-docs.html, the Extensions API's reference (shown at /api).
	build: {
		target: "es2020",
		assetsDir: "build",
		rollupOptions: {
			input: { main: "index.html", privacy: "privacy.html", "api-docs": "api-docs.html" },
			// The Canvas's brand icons (Simple Icons, ~4 MB): one chunk of their own,
			// loaded only when the icon finder's Brands tab opens.
			output: { manualChunks: (id) => (id.includes("node_modules/simple-icons/") ? "brand-icons" : undefined) },
		},
	},
	// Same Space's workers are modules (the AI engine loads more of itself as it runs).
	worker: { format: "es" },
	plugins: [
		// `npm run analyze`: a map of what's in each bundle, at dist/stats.html.
		process.env.ANALYZE && visualizer({ filename: "dist/stats.html", gzipSize: true, brotliSize: true, template: "treemap" }),
		vercelDevApi(),
		spaceEngine(),
		VitePWA({
			strategies: "injectManifest", // we keep our own service worker (src/sw.js)
			srcDir: "src",
			filename: "sw.js",
			registerType: "prompt", // a new version waits for a quiet moment (controllers/app.js), never mid-sentence
			injectRegister: false, // controllers/app.js calls registerSW() itself
			devOptions: { enabled: true, type: "module" },
			manifest: {
				name: "Sincerely Yours",
				short_name: "Sincerely",
				description: "A simple, private space to write your thoughts.",
				start_url: "/",
				scope: "/",
				display: "standalone",
				// Installed on a computer (Chrome, Edge), the app may draw in the window's title
				// bar: the tabs move up into it (styles/home/side.css, window-controls-overlay).
				display_override: ["window-controls-overlay", "standalone"],
				orientation: "portrait",
				background_color: "#f3f7f6",
				theme_color: "#f3f7f6",
				// Other apps can share files, text and links into a new note (src/sw.js).
				share_target: {
					action: "/share-target",
					method: "POST",
					enctype: "multipart/form-data",
					params: { title: "title", text: "text", url: "url", files: [{ name: "files", accept: ["*/*"] }] },
				},
				icons: [
					{ src: "/assets/app-icons/icon-192.png", sizes: "192x192", type: "image/png" },
					{ src: "/assets/app-icons/icon-512.png", sizes: "512x512", type: "image/png" },
					{ src: "/assets/app-icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
				],
			},
			injectManifest: {
				// mjs: the PDF worker. Every entry must exist in dist/: one 404 fails the
				// whole install (scripts/check-precache.js stops the build if one doesn't).
				globPatterns: ["**/*.{js,mjs,css,html,svg,png,json,webmanifest,woff,woff2,ttf}"],
				// Same Space's AI (its worker and engine) comes down only for people who turn it on.
				// KaTeX's older font formats (woff, ttf) are only for browsers without woff2: not kept offline.
				// The Canvas's brand icons are 4 MB: downloaded when first wanted, not with every update.
				globIgnores: ["space/**", "build/ai-worker-*.js", "build/whisper-worker-*.js", "build/brand-icons-*.js", "**/KaTeX_*.woff", "**/KaTeX_*.ttf"],
				// The AI worker is over the default 2 MB limit; it isn't precached anyway.
				maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
			},
		}),
	],
});
