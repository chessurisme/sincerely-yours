// A page of the Canvas as Mermaid, D2 or JSON Canvas, and back. No DOM, so the app,
// the tests and the API read and write them the same way. What those languages can't
// say stays on the page as it was: docs/wiki/canvas.md.
import { build } from "./canvas-langs/build.js";
import { fillHex, nearestColor } from "./canvas-langs/colors.js";
import { d2Shape, fromD2, toD2 } from "./canvas-langs/d2.js";
import { pageGraph } from "./canvas-langs/graph.js";
import { fromJsonCanvas, jColor, jColorIn, toJsonCanvas } from "./canvas-langs/json-canvas.js";
import { fromMermaid, mWrap, toMermaid } from "./canvas-langs/mermaid.js";

export const LANGS = [
	["sy", "Canvas code"],
	["mermaid", "Mermaid"],
	["d2", "D2"],
	["jsoncanvas", "JSON Canvas"],
];

const LANG = {
	mermaid: {
		write: (g) => toMermaid(g),
		read: fromMermaid,
		kind: (el, g) => (el.type === "shape" ? mWrap(el.shape, g.mind)[0] : "["),
		fill: fillHex,
		color: nearestColor,
	},
	d2: {
		write: (g) => toD2(g),
		read: fromD2,
		kind: (el) => d2Shape(el, el.shape),
		fill: fillHex,
		color: nearestColor,
	},
	jsoncanvas: {
		write: toJsonCanvas,
		read: fromJsonCanvas,
		kind: () => undefined,
		fill: (el) => (el.type === "shape" && el.fill !== "none" ? jColor(el.fill) : undefined),
		color: jColorIn,
	},
};

/** Whether this is a language a page can be written in, other than the canvas's own. */
export const isLang = (lang) => Object.hasOwn(LANG, lang);

/**
 * A page's elements as code in `lang`. `ctx`: { notes, boxes } by id, for the
 * words of cards and boxes; `dir` ("TD", "LR") and `mind` (false: never a
 * mind map) say how it is written, over what the page's shape suggests.
 */
export function pageCode(lang, elements, ctx = {}) {
	const g = pageGraph(elements, ctx);
	if (ctx.dir) g.dir = ctx.dir;
	if (ctx.mind === false) g.mind = false;
	return LANG[lang].write(g, ctx);
}

/**
 * Code in `lang` laid over a page's elements (none, for a new page).
 * Returns { elements, errors }: elements is null when nothing could be read,
 * so the page is left as it was. `opts.measure(text)` gives a line's width.
 */
export function readCode(lang, text, old = [], opts = {}) {
	const g = LANG[lang].read(String(text || ""));
	if (g.broken || (!g.nodes.length && !g.groups.length && g.errors.length)) return { elements: null, errors: g.errors };
	return { elements: build(old, g, LANG[lang], opts), errors: g.errors };
}

/** Which of these languages a text is written in, or "" (D2 has no sure sign, so it is never guessed). */
export function sniffLang(text) {
	const t = String(text || "").trim();
	if (/^(?:%%[^\n]*\n\s*)*(?:(?:flowchart|graph)(?:\s+(?:TD|TB|BT|LR|RL))?|mindmap)\s*;?\s*(?:\n|$)/i.test(t)) return "mermaid";
	if (t.startsWith("{") && /"nodes"\s*:/.test(t)) {
		try {
			return Array.isArray(JSON.parse(t).nodes) ? "jsoncanvas" : "";
		} catch (_) {
			return "";
		}
	}
	return "";
}
