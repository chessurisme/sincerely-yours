// A picture's layout and size in a note: full width, or at the left or right
// with the words beside it, and how wide it is, as a share of the column it
// sits in (so it reads the same on a phone and a wide screen). Kept in the
// markdown right after the picture's `![…](…)`, the way a table keeps its
// options on a `{: …}` line: `{: .left}`, `{: width=40%}`, `{: .right width=30%}`.
// A picture with none is as it always was: at its own size, in the middle.
// Anything that turns a note into plain words drops the mark with the picture
// (utils/data-images.js, models/note.js: DATA_IMAGE_RE).

export const LAYOUTS = ["full", "left", "right"];
export const MIN_WIDTH = 10;
export const MAX_WIDTH = 100;

/** A width as a whole percent between MIN_WIDTH and MAX_WIDTH, or null for none. */
export function cleanWidth(width) {
	if (width === null || width === undefined || width === "") return null;
	const n = Math.round(Number(width));
	return Number.isFinite(n) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, n)) : null;
}

/** The mark for a layout and a width, as written after the picture ("" for neither). */
export function layoutMark(layout, width = null) {
	const parts = [];
	if (LAYOUTS.includes(layout)) parts.push(`.${layout}`);
	const w = cleanWidth(width);
	if (w !== null) parts.push(`width=${w}%`);
	return parts.length ? `{: ${parts.join(" ")}}` : "";
}

const MARK_RE = /^\{:\s*(?:\.(full|left|right))?\s*(?:width=(\d{1,3})%)?\s*\}/;

/** The mark at the start of the words after a picture: { layout, width, length }, or null. */
export function readMark(text) {
	const m = MARK_RE.exec(text || "");
	if (!m || (!m[1] && !m[2])) return null;
	return { layout: m[1] || "", width: cleanWidth(m[2]), length: m[0].length };
}
