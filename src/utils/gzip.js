import { gzipHere } from "./gzip-here.js";

/** Under this many bytes, starting a worker takes longer than the work. */
const SMALL = 1024 * 1024;

function inWorker(blob) {
	return new Promise((resolve, reject) => {
		const worker = new Worker(new URL("./gzip-worker.js", import.meta.url), { type: "module", name: "gzip" });
		const end = (settle, value) => {
			worker.terminate();
			settle(value);
		};
		worker.onmessage = ({ data }) => (data.blob ? end(resolve, data.blob) : end(reject, new Error(data.error)));
		worker.onerror = () => end(reject, new Error("The worker stopped"));
		worker.postMessage(blob);
	});
}

/**
 * Gzips a Blob, a big one in a worker so nothing waits for it. Resolves to
 * null where the browser can't gzip.
 */
export async function gzipBlob(blob) {
	if (typeof CompressionStream === "undefined") return null;
	if (blob.size < SMALL || typeof Worker !== "function") return gzipHere(blob);
	// A worker that can't start costs a pause, not the backup.
	return inWorker(blob).catch(() => gzipHere(blob));
}
