// Loaded only when an image needs a copy. PNG is preferred for screenshots;
// a high-quality WebP and then smaller dimensions make oversized images fit.
import { IMAGE_PROFILES } from "../config/images.js";
import { shrinkImage } from "./image-shrink.js";
import { imageInfo } from "./image-info.js";

export async function optimizeImage(blob, { profile = "note", ...overrides } = {}) {
	const { maxBytes, maxDimension } = { ...IMAGE_PROFILES[profile], ...overrides };
	const info = imageInfo(await blob.slice(0, 256 * 1024).arrayBuffer());
	const type = info.type || blob.type;
	const original = type !== blob.type ? new Blob([blob], { type }) : blob;
	if (info.animated || info.animated === null || type === "image/svg+xml" || !type.startsWith("image/")) {
		if (profile === "canvas" && (info.animated || info.animated === null) && blob.size > maxBytes) throw new Error("This animated picture is too large. Use a smaller animated file");
		return original;
	}
	const canKeep = profile !== "canvas" || ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(type);
	if (canKeep && blob.size < Math.min(150_000, maxBytes) && info.width && Math.max(info.width, info.height) <= maxDimension) return original;
	let width = info.width, height = info.height;
	if (!width || !height) {
		const image = new Image(), url = URL.createObjectURL(original);
		try { image.src = url; await image.decode(); width = image.naturalWidth; height = image.naturalHeight; }
		finally { URL.revokeObjectURL(url); }
	}
	if (!width || !height) throw new Error("This picture couldn't be read");
	// An already prepared WebP should survive another paste without another lossy encode.
	if (type === "image/webp" && blob.size <= maxBytes && Math.max(width, height) <= maxDimension) return original;
	const plan = { width, height, type, maxBytes, maxDimension, canKeep };
	// In the worker where the browser can (OffscreenCanvas), so the page keeps
	// answering taps; on the page otherwise, or if the worker can't start.
	const off = await inWorker(original, plan).catch((e) => (e?.fromWorker ? Promise.reject(new Error(e.message)) : undefined));
	if (off !== undefined) return off;
	return shrinkImage(original, plan, pageSurface);
}

/** A surface on a <canvas> in the page. */
function pageSurface(w, h) {
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	return {
		draw: (bitmap) => canvas.getContext("2d").drawImage(bitmap, 0, 0),
		encode: (mime, quality) => new Promise((r) => canvas.toBlob(r, mime, quality)),
	};
}

let worker = null;
let nextId = 0;
const waiting = new Map();

/**
 * Shrinks in the worker. Resolves the Blob to keep, or rejects: with
 * `fromWorker` when the picture itself can't be done (the page wouldn't do
 * better), plain when there's no worker to ask (the page does it then).
 */
function inWorker(blob, plan) {
	if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || !OffscreenCanvas.prototype.convertToBlob) return Promise.reject(new Error("No worker"));
	if (!worker) {
		worker = new Worker(new URL("./image-encode-worker.js", import.meta.url), { type: "module", name: "image-encode" });
		worker.onmessage = ({ data }) => {
			const job = waiting.get(data.id);
			if (!job) return;
			waiting.delete(data.id);
			if (data.error) job.reject(Object.assign(new Error(data.error), { fromWorker: true }));
			// null: the original is as good, so it is kept.
			else job.resolve(data.blob || job.blob);
		};
		// A worker that can't start (or fails outright): every waiting picture is done on the page.
		worker.onerror = () => {
			for (const job of waiting.values()) job.reject(new Error("The worker stopped"));
			waiting.clear();
			worker?.terminate();
			worker = null;
		};
	}
	const id = ++nextId;
	return new Promise((resolve, reject) => {
		waiting.set(id, { blob, resolve, reject });
		worker.postMessage({ id, blob, plan });
	});
}
