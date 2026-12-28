// Presses a Blob small for utils/gzip.js. On the page, 80 MB of cards and
// pictures held every tap for more than a second.
import { gzipHere } from "./gzip-here.js";

self.onmessage = async ({ data: blob }) => {
	try {
		self.postMessage({ blob: await gzipHere(blob) });
	} catch (e) {
		self.postMessage({ error: e?.message || "It couldn't be made smaller" });
	}
};
