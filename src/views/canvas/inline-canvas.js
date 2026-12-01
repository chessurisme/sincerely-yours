// Drawing a canvas that lives in a note (models/inline-canvas.js): its
// Mermaid laid out as a board and drawn as a picture, with the Canvas's own
// look. Loaded the first time a note holds one: in the editor
// (views/editor/canvas-block.js) and in the reader, where each ```mermaid
// block is drawn in place of its code.
import { readBoard } from "../../models/inline-canvas.js";
import { picture, textWidth } from "./render.js";

export * from "../../models/inline-canvas.js";

const theme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** A line's width as the Canvas measures it, so boxes fit their words. */
export const measure = (s) => textWidth(s, "sans", 20);

/** The board for the code, measured. */
export const boardOf = (code) => readBoard(code, measure);

/**
 * The board as a picture: { svg, w, h, x, y } or null when it's empty.
 * `picked`: a box to ring; `aim`: a second box to ring, dashed (the one a link would reach).
 */
export function drawBoard(els, { picked = "", aim = "" } = {}) {
	const byId = new Map(els.map((e) => [e.id, e]));
	const pic = picture(els, { theme: theme(), byId, background: false, pad: 20 });
	if (!pic) return null;
	const ring = (id, dashed) => {
		const el = byId.get(id);
		if (!el) return "";
		return `<rect class="canvas-block__ring${dashed ? " canvas-block__ring--aim" : ""}" x="${el.x - 6}" y="${el.y - 6}" width="${el.w + 12}" height="${el.h + 12}" rx="10" fill="none"/>`;
	};
	const rings = ring(picked, false) + (aim && aim !== picked ? ring(aim, true) : "");
	return rings ? { ...pic, svg: pic.svg.replace(/<\/svg>$/, `${rings}</svg>`) } : pic;
}

/** The board point under a pointer on a drawn picture. */
export function boardPoint(svg, pic, e) {
	const r = svg.getBoundingClientRect();
	if (!r.width || !r.height) return null;
	return { x: pic.x + ((e.clientX - r.left) * pic.w) / r.width, y: pic.y + ((e.clientY - r.top) * pic.h) / r.height };
}

/** Words for a screen reader: what the boxes say. */
export function describe(els) {
	const words = els.filter((e) => e.type === "shape" || e.type === "text").map((e) => e.text).filter(Boolean);
	return words.length ? `Canvas: ${words.slice(0, 12).join(", ")}${words.length > 12 ? ", …" : ""}` : "Empty canvas";
}

/** Each ```mermaid block in `root` (the reader's note) drawn as its board; one that can't be read stays code. */
export function drawCanvasBlocks(root) {
	for (const code of root.querySelectorAll("pre > code.language-mermaid")) {
		const pre = code.parentElement;
		const spot = pre.parentElement && pre.parentElement.classList.contains("code-block") ? pre.parentElement : pre;
		const { els, ok } = boardOf(code.textContent);
		const pic = ok ? drawBoard(els) : null;
		if (!pic) continue;
		const box = document.createElement("figure");
		box.className = "canvas-block canvas-block--read";
		box.setAttribute("role", "img");
		box.setAttribute("aria-label", describe(els));
		box.innerHTML = `<div class="canvas-block__board">${pic.svg}</div>`;
		box.querySelector("svg").style.maxWidth = `${Math.ceil(pic.w)}px`;
		spot.replaceWith(box);
	}
}
