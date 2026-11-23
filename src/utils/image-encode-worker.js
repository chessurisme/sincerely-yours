// The picture encoder's worker (utils/image-encode.js): drawing a big picture
// smaller and encoding it took a tenth of a second or more on the page, while
// a tap waited. Here it takes as long, but nothing waits for it.
import { offscreenSurface, shrinkImage } from "./image-shrink.js";

self.onmessage = async ({ data: { id, blob, plan } }) => {
	try {
		const out = await shrinkImage(blob, plan, offscreenSurface);
		self.postMessage({ id, blob: out === blob ? null : out });
	} catch (e) {
		self.postMessage({ id, error: e?.message || "This picture couldn't be read" });
	}
};
