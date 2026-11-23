// Small copies of the big pictures kept inside cards' own text.
//
// A pasted or added picture is kept in the note as a data: link, up to 2560
// px (and an older one can be larger, several MB). A card shows it a few
// hundred px wide, but the browser still unpacked the whole picture to draw
// it: with a hundred and more of them that was gigabytes to unpack while
// scrolling, and seconds of drawing. So a card shows a copy WIDTH px wide,
// made once while the browser is idle and kept in the Cache Storage for the
// next visits. The reader still shows the picture itself.
//
// Until its copy is made, a card shows the picture as it is. A GIF keeps
// moving and an SVG stays sharp: they're always shown as they are.

const CACHE = "card-thumbs-v2";
const PREFIX = "/__card-thumbs/";
const MIN_CHARS = 150_000; // a smaller picture is cheap to draw as it is
const SHRINKABLE = /^data:image\/(?:jpe?g|png|webp|avif|bmp)[;,]/i;

const hasCaches = typeof caches !== "undefined";
const urls = new Map(); // key -> the copy's blob: URL, or "" when the picture is small enough as it is
const loading = new Map(); // key -> Promise of that
const waiting = new Map(); // key -> the picture to make a copy of
const shownAs = new WeakMap(); // img -> the key it shows, so a late copy never lands on a reused <img>
// The copies kept, once read: key -> [width, height] ([0, 0]: shown as it is).
// The size is in the copy's name, so a card has its picture's shape before
// the copy has loaded, and nothing moves when it does.
let stored = null;

/**
 * A short name for a picture, without reading all of it: its length and
 * letters taken all along it. (Reading every letter of fifty MB of pictures
 * for every card drawn was itself a freeze.)
 */
export function thumbKey(src) {
	const n = src.length;
	let h = 0x811c9dc5;
	const step = Math.max(1, Math.floor(n / 512));
	// Every `step`th letter, then each of the last 64.
	for (let i = 0; i < n; i += step) h = Math.imul(h ^ src.charCodeAt(i), 0x01000193);
	for (let i = Math.max(0, n - 64); i < n; i++) h = Math.imul(h ^ src.charCodeAt(i), 0x01000193);
	return `${n.toString(36)}-${(h >>> 0).toString(36)}`;
}

// Which copies are kept is read as the app opens, before the first cards are drawn.
(hasCaches ? caches.open(CACHE).then((c) => c.keys()) : Promise.resolve([])).then(
	(reqs) =>
		(stored = new Map(
			reqs.map((r) => {
				const [key, size = "0x0"] = new URL(r.url).pathname.slice(PREFIX.length).split("/");
				return [key, size.split("x").map(Number)];
			}),
		)),
	() => (stored = new Map()),
);

/** Where a copy is kept: its key and its size. */
export const copyPath = (key, [w, h]) => `${PREFIX}${key}/${w}x${h}`;

/** The copy's shape on the <img> before it loads (styles/cards/article.css reads --pic-ratio). */
function shape(img, key) {
	const [w, h] = (stored && stored.get(key)) || [0, 0];
	if (!w || !h) return;
	img.width = w;
	img.height = h;
	img.style.setProperty("--pic-ratio", `auto ${w} / ${h}`);
}

function show(img, key, src, url) {
	if (shownAs.get(img) !== key) return;
	if (url) shape(img, key);
	img.src = url || src;
}

/** A copy kept from an earlier visit, as a blob: URL (null when it's gone). Read by the late file. */
function copyFor(key) {
	if (!loading.has(key)) loading.set(key, late().then((m) => m.readCopy(key, stored.get(key), { urls, cache: CACHE, copyPath })).catch(() => null));
	return loading.get(key);
}

/** Gives `img` the picture `src`: its small copy when there is one, else the picture itself. */
export function cardPicture(img, src, file = null) {
	track(img, src);
	const attached = file?.id && file.size >= MIN_CHARS && /^image\/(?:jpe?g|png|webp|avif|bmp)$/i.test(file.type);
	if (!hasCaches || !src || (!attached && (src.length < MIN_CHARS || !SHRINKABLE.test(src.slice(0, 40))))) {
		shownAs.delete(img);
		img.src = src;
		return;
	}
	const key = attached ? `file-${file.id}-${file.size}` : thumbKey(src);
	shownAs.set(img, key);
	const url = urls.get(key);
	if (url !== undefined) {
		show(img, key, src, url);
		return;
	}
	const size = stored && stored.get(key);
	if (size && !size[0]) {
		// Small enough as it is.
		urls.set(key, "");
		img.src = src;
		return;
	}
	if (size) {
		// Kept from an earlier visit: read in a moment (the big picture is never unpacked).
		shape(img, key);
		copyFor(key).then((got) => (got === null ? (show(img, key, src, ""), want(key, src, img)) : show(img, key, src, got)));
		return;
	}
	img.src = src;
	// (Before the kept copies are known, as can happen only before the notes have loaded, it's shown as it is.)
	if (stored) want(key, src, img);
}

// data-pic says how a card's picture is doing: "loading" (the card wears a
// turning rainbow) or "failed" (it offers Retry, views/cards/media.js).
const asked = new WeakMap(); // img -> the picture it was given, to fall back to
function track(img, src) {
	if (!src) return;
	const first = !asked.has(img);
	asked.set(img, src);
	img.dataset.pic = "loading";
	img.parentElement?.classList.remove("pic-failed");
	if (!first) return;
	img.addEventListener("load", () => {
		delete img.dataset.pic;
		img.parentElement?.classList.remove("pic-failed");
	});
	img.addEventListener("error", () => {
		// A small copy let go to save memory can't be drawn any more: show the picture itself.
		if (img.src.startsWith("blob:") && img.src !== asked.get(img)) img.src = asked.get(img);
		else {
			img.dataset.pic = "failed";
			// The space it leaves (styles/cards/image.css). A class, not a bare :has() rule:
			// that one was checked against every element on the page at every change.
			img.parentElement?.classList.add("pic-failed");
		}
	});
}

// The <img>s showing a big picture until its copy is made, by key.
const swapLater = new Map();

function want(key, src, img) {
	if (!swapLater.has(key)) swapLater.set(key, new Set());
	swapLater.get(key).add(img);
	if (!waiting.has(key)) waiting.set(key, src);
	pump();
}

// Copies are made, kept and read back by a file of its own, loaded the first time one is wanted.
let maker = null;
const late = () => (maker = maker || import("./card-thumbs-make.js"));
function pump() {
	late().then((m) => m.pump({ waiting, urls, swapLater, stored, show, cache: CACHE, copyPath })).catch(() => {});
}

export function trimThumbnailMemory(active = new Set()) {
 for (const [key, url] of urls) {
  if (urls.size <= 160) break;
  if (active.has(url)) continue;
  if (url) URL.revokeObjectURL(url);
  urls.delete(key); loading.delete(key);
 }
 for (const [key, nodes] of swapLater) {
  for (const node of nodes) if (!node.isConnected) nodes.delete(node);
  if (!nodes.size) { swapLater.delete(key); waiting.delete(key); }
 }
}
