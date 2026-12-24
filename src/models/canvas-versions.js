// A canvas's earlier versions, newest first, kept in the canvas itself
// (doc.versions: { savedAt, pages, star? }) so they travel with its card and
// the backup. One is taken when an editing session starts changing the board,
// and at most every ten minutes after (controllers/canvas/core.js). A starred
// version is a milestone: it is never dropped to make room.
//
// Pictures are big, and mostly the same from one version to the next: a picture
// the same as in the next newer version (same element, same src) is kept as
// SAME. The newest version keeps every picture whole, so no version leans on
// the board as it is now, which can lose a picture at any time.
import { SAME } from "./canvas-check.js";

export const KEEP = 20; // versions kept besides the starred ones
export const MAX_STARS = 20;

const pictures = (pages) => new Map(pages.flatMap((p) => p.elements.filter((e) => e.type === "image").map((e) => [e.id, e.src])));
const swap = (pages, fn) => pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.type === "image" ? fn(e) : e)) }));

/** Every version with its pictures whole, newest first. */
export function resolve(versions) {
	let newer = null;
	return versions.map((v) => {
		const srcs = newer && pictures(newer);
		const pages = swap(v.pages, (e) => (e.src === SAME ? { ...e, src: (srcs && srcs.get(e.id)) || "" } : e));
		newer = pages;
		return { ...v, pages };
	});
}

/** Whole versions packed again: each picture the same as the version before it becomes SAME. */
function pack(full) {
	let newer = null;
	return full.map((v) => {
		const srcs = newer && pictures(newer);
		const pages = srcs ? swap(v.pages, (e) => (e.src && srcs.get(e.id) === e.src ? { ...e, src: SAME } : e)) : v.pages;
		newer = v.pages;
		return { ...v, pages };
	});
}

/** The versions with `pages` (the board as it was, at `savedAt`) kept as the newest; the oldest unstarred beyond KEEP go. */
export function addVersion(versions, pages, savedAt, star = false) {
	const full = [{ savedAt, pages: JSON.parse(JSON.stringify(pages)), ...(star ? { star: true } : {}) }, ...resolve(versions)];
	let plain = 0;
	return pack(full.filter((v) => v.star || ++plain <= KEEP));
}

/** Stars a version (a milestone) or takes the star off. Returns the versions, or null when no more stars fit. */
export function starVersion(versions, i, on) {
	if (on && versions.filter((v) => v.star).length >= MAX_STARS) return null;
	return versions.map((v, k) => {
		if (k !== i) return v;
		const { star: _, ...rest } = v;
		return on ? { ...rest, star: true } : rest;
	});
}
