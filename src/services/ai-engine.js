// The engine the on-device AIs run on (ONNX Runtime), served by the app itself. Only for
// their workers (space/ai-worker.js, hear/whisper-worker.js): never import it in the page.
import { env } from "@huggingface/transformers";
import { SPACE_ENGINE_PATH } from "../config/constants.js";

const ENGINE = "ort-wasm-simd-threaded";
let cacheName = "";
let engine = null;

/** Sets where this worker keeps its models and engine (a Cache Storage name). Call once, first. */
export function setUpEngine(cache) {
	cacheName = cache;
	env.allowLocalModels = false;
	env.useBrowserCache = true;
	env.cacheKey = cache;
	// The engine is ours to load (below), not from a CDN.
	env.useWasmCache = false;
	env.backends.onnx.wasm.wasmPaths = { mjs: `${SPACE_ENGINE_PATH}${ENGINE}.mjs`, wasm: `${SPACE_ENGINE_PATH}${ENGINE}.wasm` };
	// Threads need a cross-origin-isolated page, which this isn't.
	env.backends.onnx.wasm.numThreads = 1;
}

/** The engine's 14 MB, from Cache Storage (another AI here may have brought it) or the app, with its progress counted like a model file's. */
export function loadEngine(progress) {
	if (engine) return engine;
	engine = (async () => {
		const url = new URL(`${SPACE_ENGINE_PATH}${ENGINE}.wasm`, self.location.origin).href;
		const cache = await caches.open(cacheName);
		let res = await cache.match(url);
		if (!res) {
			// The other AI's copy, copied: deleting one from Settings must leave the other working offline.
			res = await caches.match(url);
			if (res) await cache.put(url, res.clone());
		}
		if (!res) {
			const got = await fetch(url);
			if (!got.ok) throw new Error(`The AI engine didn't load (${got.status})`);
			const total = Number(got.headers.get("content-length")) || 0;
			const reader = got.body.getReader();
			const chunks = [];
			let loaded = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				chunks.push(value);
				loaded += value.length;
				progress({ status: "progress", name: "engine", file: ENGINE, loaded, total });
			}
			const blob = new Blob(chunks, { type: "application/wasm" });
			await cache.put(url, new Response(blob, { headers: { "Content-Type": "application/wasm" } }));
			res = new Response(blob);
		}
		env.backends.onnx.wasm.wasmBinary = await res.arrayBuffer();
	})().catch((e) => {
		engine = null;
		throw e;
	});
	return engine;
}
