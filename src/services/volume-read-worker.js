// Reads downloaded volumes off the page (services/volume-read.js), so a big
// one doesn't stop taps and scrolling while its JSON is parsed and summed.
import { readVolumeText } from "./volume-read-core.js";

self.onmessage = async ({ data }) => {
	try {
		self.postMessage({ id: data.id, result: await readVolumeText(data.text, { sum: data.sum }) });
	} catch (e) {
		self.postMessage({ id: data.id, error: (e && e.message) || String(e) });
	}
};
