// Same Space's AI, in its own worker so the page never waits for it. Two
// small models from Hugging Face, run here on the device with Transformers.js:
//   text:    what a card is about (SPACE_TEXT_MODEL, 384 numbers)
//   picture: what a picture looks like, and a few words in the same space
//            (SPACE_IMAGE_MODEL, 512 numbers)
// Nothing a card says leaves the device: the models come down once and are
// kept in Cache Storage (SPACE_MODEL_CACHE), with the AI engine the app
// serves itself (SPACE_ENGINE_PATH, vite.config.js), since this app's
// security rules only run scripts from its own site.
//
// Messages in: { id, op, ... }. Out: { id, ok, result } or { id, ok: false, error },
// and { op: "progress", file, loaded, total } while a model downloads.
import { AutoProcessor, AutoTokenizer, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, env, pipeline, RawImage } from "@huggingface/transformers";
import { SPACE_DTYPE, SPACE_ENGINE_PATH, SPACE_IMAGE_MODEL, SPACE_MODEL_CACHE, SPACE_TEXT_MODEL } from "../../config/constants.js";
import { quantize, toLab } from "../../models/space-score.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
env.cacheKey = SPACE_MODEL_CACHE;
// The engine is ours to load (below), not from a CDN.
env.useWasmCache = false;
const ENGINE = "ort-wasm-simd-threaded";
env.backends.onnx.wasm.wasmPaths = { mjs: `${SPACE_ENGINE_PATH}${ENGINE}.mjs`, wasm: `${SPACE_ENGINE_PATH}${ENGINE}.wasm` };
// Threads need a cross-origin-isolated page, which this isn't.
env.backends.onnx.wasm.numThreads = 1;

const OPTS = { dtype: SPACE_DTYPE, device: "wasm" };
const PICTURE_SIDE = 224; // what the picture model looks at anyway
const COLOR_SIDE = 24;

let progressFor = null; // the download asking for progress, if any
const progress = (data) => {
	if (!progressFor || !data || data.status !== "progress") return;
	postMessage({ op: "progress", file: `${data.name || ""}/${data.file || ""}`, loaded: data.loaded || 0, total: data.total || 0 });
};

// ---- The engine ------------------------------------------------------------------

let engine = null;

/** The engine's 14 MB, from Cache Storage or the app, with its progress counted like a model file's. */
function loadEngine() {
	if (engine) return engine;
	engine = (async () => {
		const url = new URL(`${SPACE_ENGINE_PATH}${ENGINE}.wasm`, self.location.origin).href;
		const cache = await caches.open(SPACE_MODEL_CACHE);
		let res = await cache.match(url);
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

// ---- The models ------------------------------------------------------------------

let text = null;
let picture = null;

function loadText() {
	if (!text)
		text = loadEngine()
			.then(() => pipeline("feature-extraction", SPACE_TEXT_MODEL, { ...OPTS, progress_callback: progress }))
			.catch((e) => {
				text = null;
				throw e;
			});
	return text;
}

function loadPicture() {
	if (!picture)
		picture = loadEngine()
			.then(async () => {
				const o = { ...OPTS, progress_callback: progress };
				const [vision, processor, words, tokenizer] = await Promise.all([
					CLIPVisionModelWithProjection.from_pretrained(SPACE_IMAGE_MODEL, o),
					AutoProcessor.from_pretrained(SPACE_IMAGE_MODEL, { progress_callback: progress }),
					CLIPTextModelWithProjection.from_pretrained(SPACE_IMAGE_MODEL, o),
					AutoTokenizer.from_pretrained(SPACE_IMAGE_MODEL, { progress_callback: progress }),
				]);
				return { vision, processor, words, tokenizer };
			})
			.catch((e) => {
				picture = null;
				throw e;
			});
	return picture;
}

/** Whether a model's files are in Cache Storage already (nothing is downloaded to check). */
async function hasModel(model) {
	if (!(await caches.has(SPACE_MODEL_CACHE))) return false;
	const cache = await caches.open(SPACE_MODEL_CACHE);
	const keys = await cache.keys();
	return keys.some((r) => r.url.includes(`/${model}/`) && /\.onnx(?:$|\?)/.test(r.url));
}

// ---- Reading cards ----------------------------------------------------------------

/** Rows of a tensor as byte vectors. */
function rowsOf(tensor) {
	const [n, d] = tensor.dims.length === 2 ? tensor.dims : [1, tensor.dims[tensor.dims.length - 1]];
	const out = [];
	for (let i = 0; i < n; i++) out.push(quantize(tensor.data.subarray(i * d, (i + 1) * d)));
	return out;
}

async function embedTexts(texts) {
	const run = await loadText();
	const out = await run(texts, { pooling: "mean", normalize: true });
	return rowsOf(out);
}

async function embedLookTexts(texts) {
	const { words, tokenizer } = await loadPicture();
	const inputs = tokenizer(texts, { padding: "max_length", truncation: true });
	const { text_embeds } = await words(inputs);
	return rowsOf(text_embeds);
}

/** A picture (a Blob, or a link fetched here) made small: for the model, and its colors. */
async function smallPicture(src) {
	let blob = src;
	if (typeof src === "string") {
		const res = await fetch(src, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
		if (!res.ok) throw new Error("picture");
		blob = await res.blob();
	}
	const full = await createImageBitmap(blob);
	const scale = PICTURE_SIDE / Math.min(full.width, full.height);
	const w = Math.max(1, Math.round(full.width * Math.min(1, scale)));
	const h = Math.max(1, Math.round(full.height * Math.min(1, scale)));
	const canvas = new OffscreenCanvas(w, h);
	canvas.getContext("2d").drawImage(full, 0, 0, w, h);
	full.close();
	return canvas;
}

/** A picture's main colors (up to five), as Lab, from a small copy of it. */
function colorsOf(canvas) {
	const c = new OffscreenCanvas(COLOR_SIDE, COLOR_SIDE);
	const ctx = c.getContext("2d");
	ctx.drawImage(canvas, 0, 0, COLOR_SIDE, COLOR_SIDE);
	const data = ctx.getImageData(0, 0, COLOR_SIDE, COLOR_SIDE).data;
	// Buckets of 4 levels a channel: the five fullest, each its average color.
	const buckets = new Map();
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3] < 128) continue;
		const key = ((data[i] >> 6) << 4) | ((data[i + 1] >> 6) << 2) | (data[i + 2] >> 6);
		const b = buckets.get(key) || [0, 0, 0, 0];
		b[0] += data[i];
		b[1] += data[i + 1];
		b[2] += data[i + 2];
		b[3]++;
		buckets.set(key, b);
	}
	return [...buckets.values()]
		.sort((a, b) => b[3] - a[3])
		.slice(0, 5)
		.filter((b) => b[3] >= 8)
		.map((b) => toLab([b[0] / b[3], b[1] / b[3], b[2] / b[3]]));
}

/** Just the colors of pictures: no model, so they count before the picture model is here. */
async function picturesColors(items) {
	const out = [];
	for (const { id, src } of items) {
		try {
			out.push({ id, look: null, colors: colorsOf(await smallPicture(src)) });
		} catch (_) {
			out.push({ id, look: null, colors: null });
		}
	}
	return out;
}

async function embedPictures(items) {
	const { vision, processor } = await loadPicture();
	const out = [];
	for (const { id, src } of items) {
		try {
			const canvas = await smallPicture(src);
			const inputs = await processor(RawImage.fromCanvas(canvas));
			const { image_embeds } = await vision(inputs);
			out.push({ id, look: rowsOf(image_embeds)[0], colors: colorsOf(canvas) });
		} catch (_) {
			out.push({ id, look: null, colors: null }); // can't be read (a link that won't share its picture)
		}
	}
	return out;
}

// ---- Messages ------------------------------------------------------------------------

const OPS = {
	async status() {
		return { text: await hasModel(SPACE_TEXT_MODEL), picture: await hasModel(SPACE_IMAGE_MODEL) };
	},
	/** Downloads (or just loads) the models asked for, with progress. */
	async download({ picture: withPicture }) {
		progressFor = true;
		try {
			await loadText();
			if (withPicture) await loadPicture();
		} finally {
			progressFor = null;
		}
		return true;
	},
	async texts({ texts }) {
		return embedTexts(texts);
	},
	async lookTexts({ texts }) {
		return embedLookTexts(texts);
	},
	async pictures({ items }) {
		return embedPictures(items);
	},
	async colors({ items }) {
		return picturesColors(items);
	},
};

self.onmessage = async (e) => {
	const { id, op, ...args } = e.data || {};
	try {
		const result = await OPS[op](args);
		postMessage({ id, ok: true, result });
	} catch (err) {
		postMessage({ id, ok: false, error: String((err && err.message) || err) });
	}
};
