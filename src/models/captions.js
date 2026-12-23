// A picture's caption: one sentence under it in the picture viewer, in place of
// its file name. Written by the AI (api/summarize.js) or by the person, whose
// words the AI never writes over. No DOM (tested).
//
// Kept on the card as `captions`: { [key]: { text, byHand? } }, one per picture.
// An empty one is only kept `byHand`: the person took the caption off, so the
// AI isn't asked for it again.
// It imports nothing: the service worker reads it too, through note-guard.js.

export const CAPTION_MAX = 300;
const MOST = 60; // captions one card keeps
const KEY = /^(?:file:[\w-]{1,100}|[du][\w-]{1,40})$/;

/** A short print of a string (FNV-1a). */
function print(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return (h >>> 0).toString(36);
}

/**
 * The name a picture's caption is kept under: its file's id, or a short print
 * of its address. A pasted picture is hundreds of KB of text, so letters taken
 * all along it, and its length, stand for the whole.
 */
export function captionKey(src) {
	if (typeof src !== "string" || !src) return "";
	if (src.startsWith("file:")) return src;
	if (!src.startsWith("data:")) return `u${print(src)}`;
	const step = Math.max(1, Math.floor(src.length / 512));
	let some = "";
	for (let i = 0; i < src.length; i += step) some += src[i];
	return `d${src.length.toString(36)}-${print(some + src.slice(-64))}`;
}

const oneLine = (text) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, CAPTION_MAX) : "");

/** Well-formed captions only (backups, imports, sync), or null when there are none. */
export function normalizeCaptions(captions) {
	if (!captions || typeof captions !== "object" || Array.isArray(captions)) return null;
	const out = {};
	for (const [key, c] of Object.entries(captions).slice(0, MOST)) {
		const text = oneLine(c && c.text);
		const byHand = !!c && c.byHand === true;
		if (KEY.test(key) && (text || byHand)) out[key] = { text, ...(byHand ? { byHand: true } : {}) };
	}
	return Object.keys(out).length ? out : null;
}

/** The caption kept for picture `src` of a card: { text, byHand? }, or null. */
export const captionOf = (n, src) => (n && n.captions && n.captions[captionKey(src)]) || null;

/** The card with the AI's captions ({ key: text }) on it; one the person wrote or took off stays. */
export function withAiCaptions(n, found) {
	const captions = { ...n.captions };
	for (const [key, text] of Object.entries(found || {})) if (oneLine(text) && !captions[key]?.byHand) captions[key] = { text: oneLine(text) };
	const kept = normalizeCaptions(captions);
	return kept ? { ...n, captions: kept } : n;
}

/** The card with the person's own caption on picture `src`; "" takes the caption off for good. */
export function withOwnCaption(n, src, text) {
	const { [captionKey(src)]: _old, ...rest } = n.captions || {};
	// First, so it is never the one left out of a full list.
	return { ...n, captions: normalizeCaptions({ [captionKey(src)]: { text: oneLine(text), byHand: true }, ...rest }) };
}

/**
 * Two copies' captions as one, for a sync: `mine` (the copy that won), with what
 * only the other has, and the other's own words over the AI's. Returns `mine`
 * itself when nothing is added.
 */
export function mergeCaptions(mine, theirs) {
	const add = Object.entries(theirs || {}).filter(([key, c]) => !mine?.[key] || (c.byHand && !mine[key].byHand));
	return add.length ? { ...mine, ...Object.fromEntries(add) } : mine;
}

const PICTURE_FILE = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|tiff?|ico)$/i;
const BARE_NAME = /^(?:image|img|photo|picture|pic|screenshot|untitled|download|pasted[ _-]?image)?[\s_()-]*[\d\s_:().-]*$/i;

/**
 * A picture's words when they say something: "" for a file's name
 * ("d195b5b3.jpg", "IMG_2031", "Screenshot_20261224-015607", a long code).
 */
export function realWords(words) {
	const text = oneLine(words);
	if (PICTURE_FILE.test(text) || BARE_NAME.test(text)) return "";
	if (!/\s/.test(text) && text.length > 7 && /\d/.test(text)) return "";
	return text;
}
