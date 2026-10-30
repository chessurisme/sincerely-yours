// The newest cards keep everything they show: asks the service worker to hold
// on to their pictures and typefaces while there's a connection. Files kept in
// a note are already on the device (controllers/file-restore.js).
import { byActivity } from "../models/note.js";
import { noteImageSources } from "../models/note-images.js";
import { state } from "../models/state.js";

const NEWEST = 50;
const EVERY_MS = 10 * 60 * 1000;

let warmedAt = 0;

const isRemote = (src) => typeof src === "string" && /^https:\/\//.test(src);

function picturesOf(n) {
	const a = n.article || {};
	const slides = Array.isArray(a.slides) ? a.slides.map((s) => s && s.src) : [];
	return [a.image, a.originalImage, ...(a.pictures || []), ...slides, ...noteImageSources(n)].filter(isRemote);
}

const fontOf = (n) => {
	const files = n.article && n.article.font && n.article.font.files;
	return files && isRemote(files[400]) ? [files[400]] : [];
};

export async function warmNewestCards() {
	if (state.offline || !navigator.serviceWorker || navigator.connection?.saveData) return;
	// Runs after every sync, which can be every save; cards on screen are kept as they load anyway.
	if (Date.now() - warmedAt < EVERY_MS) return;
	warmedAt = Date.now();
	const newest = [...state.notes].sort(byActivity).slice(0, NEWEST);
	const images = [...new Set(newest.flatMap(picturesOf))];
	const fonts = [...new Set(newest.flatMap(fontOf))];
	if (!images.length && !fonts.length) return;
	const reg = await navigator.serviceWorker.ready;
	reg.active?.postMessage({ type: "WARM_CARDS", images, fonts });
}

export function initOfflineCards() {
	window.addEventListener("sy-network", warmNewestCards);
}
