// Serve the production artifact with the deployment headers, including API
// responses. This catches behavior that Vite's development server cannot.
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { resolve, extname } from "node:path";
import share from "../api/share-target.js";

const root = resolve("dist");
const headers = JSON.parse(readFileSync("vercel.json", "utf8")).headers.find((row) => row.source === "/(.*)").headers;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm" };
createServer(async (req, res) => {
	for (const header of headers) res.setHeader(header.key, header.value);
	const pathname = new URL(req.url, "http://localhost").pathname;
	if (pathname === "/__test/blank") { res.setHeader("Content-Type", "text/html"); return res.end("<!doctype html><html><title>Test storage</title><body></body></html>"); }
	if (pathname === "/share-target") return share(req, res);
	if (pathname.startsWith("/api/")) { res.statusCode = 503; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ error: "not_configured" })); }
	let file = resolve(root, "." + decodeURIComponent(pathname === "/" ? "/index.html" : pathname));
	if (!file.startsWith(root + "/") || !existsSync(file) || !statSync(file).isFile()) file = resolve(root, "index.html");
	res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
	createReadStream(file).pipe(res);
}).listen(8081, "127.0.0.1", () => process.stdout.write("Production test server: 8081\n"));
