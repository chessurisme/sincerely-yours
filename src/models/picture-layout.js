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

// ── Markdown for other apps ─────────────────────────────────────────────────
// Other Markdown apps don't know the `{: .left}` mark: they show it as words,
// and the picture sits in the line, against a word. So a note saved or copied
// as Markdown writes each picture that has a layout or width as an <img> with
// `align` and `width`, which GitHub, Obsidian, Typora and VS Code all draw
// with the words beside it, as the PDF does. The note itself keeps the mark.

const DEFAULT_SIDE_WIDTH = 45; // a picture at a side with no width of its own (styles/content/blocks.css)
const PICTURE_MARK_RE = /!\[((?:[^\]\\]|\\.)*)\]\(\s*(<[^>\n]*>|(?:[^\s()\\]|\\.)+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\)(\{:[^}\n]*\})/g;
const unescapeMd = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");
const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** One picture and its mark as an <img> other apps draw at its side, or null to leave it. */
function pictureTag(alt, src, title, markText) {
	const mark = readMark(markText);
	if (!mark) return null;
	const url = src.startsWith("<") ? src.slice(1, -1) : unescapeMd(src);
	const width = mark.layout === "full" ? 100 : mark.width ?? (mark.layout ? DEFAULT_SIDE_WIDTH : null);
	const parts = [`src="${attr(url)}"`, `alt="${attr(unescapeMd(alt))}"`];
	if (title) parts.push(`title="${attr(unescapeMd(title))}"`);
	if (mark.layout === "left" || mark.layout === "right") parts.push(`align="${mark.layout}"`);
	if (width !== null) parts.push(`width="${width}%"`);
	return `<img ${parts.join(" ")}>`;
}

/** A note's markdown with its laid-out pictures as <img> tags, for other apps. Code is left as it is. */
export function portablePictures(md) {
	const text = String(md || "");
	if (!text.includes("{:")) return text;
	// Fenced code is kept as written: split on fences, change only the parts outside them.
	return text
		.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$)/m)
		.map((part, i) => (i % 2 ? part : part.replace(PICTURE_MARK_RE, (whole, alt, src, title, mark) => pictureTag(alt, src, title, mark) ?? whole)))
		.join("");
}
