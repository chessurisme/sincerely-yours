// Pins: comments put on a spot of a picture or a PDF page. A pin is a comment
// (note.comments, written and listed in the reader's comments pane like any
// other) that has `pin: { target, x, y }` where a passage comment has its
// quote. `target` names the picture or page ("page:3", "slide:<file id>",
// "img:<hash of its address>"); x and y are where on it, from 0 to 1, so a
// pin stays put at any size. Pins are numbered in the order they were made.
import { bareSrc } from "../utils/picture-width.js";

/** A short, stable name for a picture from its address (a data: address can be long). */
export function pictureKey(address) {
	const src = bareSrc(address);
	let h = 5381;
	for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
	return `img:${(h >>> 0).toString(36)}`;
}

/** Whether a comment is a pin. */
export const isPin = (c) => !!(c && c.pin);

/** A note's pins in number order (1 first). */
export function notePins(n) {
	return ((n && n.comments) || []).filter(isPin).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

/** A pin's number on its note (1, 2, 3…), or 0. */
export function pinNumber(n, id) {
	return notePins(n).findIndex((c) => c.id === id) + 1;
}

/** Where a pin is, in words: "page 3" or "a picture". */
export function pinPlace(pin) {
	const page = /^page:(\d+)$/.exec(pin.target);
	return page ? `page ${page[1]}` : "a picture";
}

const clamp = (v) => Math.min(1, Math.max(0, v));

/** A pin's spot from a backup or another device, cleaned up; null if it isn't one. */
export function normalizePin(p) {
	if (!p || typeof p.target !== "string" || !p.target || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
	return { target: p.target.slice(0, 200), x: clamp(p.x), y: clamp(p.y) };
}
