// The newest cards keep everything they show: asks the service worker to hold
// on to their pictures and typefaces while there's a connection. Files kept in
// a note are already on the device (controllers/file-restore.js).
import { noted } from "../models/problems.js";
import { byActivity } from "../models/note.js";
import { state } from "../models/state.js";

const NEWEST = 50;
const EVERY_MS = 10 * 60 * 1000;

let warmedAt = 0;

const isRemote = (src) => typeof src === "string" && /^https:\/\//.test(src);

// Pictures linked in a note's text (`![…](https://…)` or `<img src="https://…">`),
// read straight from the text: drawing 50 whole notes to find them froze the page.
const TEXT_PICTURE_RE = /!\[[^\]]*\]\(\s*<?(https:\/\/[^)\s>]+)|<img\b[^>]*?\ssrc=["'](https:\/\/[^"']+)/gi;
function textPictures(body) {
	if (!body || (!body.includes("![") && !/<img/i.test(body))) return [];
	return [...body.matchAll(TEXT_PICTURE_RE)].map((m) => (m[1] || m[2]).replace(/\\([!-/:-@[-`{-~])/g, "$1"));
}

function picturesOf(n) {
	const a = n.article || {};
	const slides = Array.isArray(a.slides) ? a.slides.map((s) => s && s.src) : [];
	return [a.image, a.originalImage, ...(a.pictures || []), ...slides, ...textPictures(n.body)].filter(isRemote);
}

const fontOf = (n) => {
	const files = n.article && n.article.font && n.article.font.files;
	return files && isRemote(files[400]) ? [files[400]] : [];
};

export function warmNewestCards() {
	if (state.offline || !navigator.serviceWorker || navigator.connection?.saveData) return;
	// Runs after every sync, which can be every save; cards on screen are kept as they load anyway.
	if (Date.now() - warmedAt < EVERY_MS) return;
	warmedAt = Date.now();
	// Nothing here is urgent: it waits till the page is idle, out of the way of opening and syncing.
	const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
	idle(() => warm().catch(noted("The newest cards could not be made ready for offline use", { part: "Offline" })), { timeout: 5000 });
}

async function warm() {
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
