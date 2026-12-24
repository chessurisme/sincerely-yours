// A page as a graph: things, frames and the lines between them. Every language
// is written from this shape, and read back into it.
import { bounds, contains } from "../canvas-boxes.js";
import { isLinear } from "../canvas.js";

export const SAFE = /^[\w-]{1,80}$/;
export const NODE_TYPES = new Set(["shape", "text", "card", "box"]);

export const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];

// ---- A page as a graph -------------------------------------------------------------

function wordsOf(el, notes, boxes) {
	if (el.type === "card") {
		const n = notes && notes.get(el.noteId);
		return (n && (n.title || (n.article && n.article.title))) || "Card";
	}
	if (el.type === "box") {
		const b = boxes && boxes.get(el.boxId);
		return (b && b.name) || "Box";
	}
	return el.text || "";
}

/**
 * The part of a page these languages can say:
 * { dir, mind, nodes: [{ id, text, shape, parent, el }], groups: [{ id, name,
 * parent, el }], edges: [{ id, from, to, label, startHead, endHead, dash, thick, el }] }
 */
export function pageGraph(elements, { notes, boxes } = {}) {
	const nodes = [];
	const groups = [];
	const ids = new Set();
	for (const el of elements) {
		if (NODE_TYPES.has(el.type)) {
			nodes.push({ id: el.id, text: wordsOf(el, notes, boxes), shape: el.type === "shape" ? el.shape : el.type === "text" ? "text" : "rectangle", el });
			ids.add(el.id);
		} else if (el.type === "frame") {
			groups.push({ id: el.id, name: el.name || "Frame", el });
			ids.add(el.id);
		}
	}
	// A thing belongs to the smallest frame it sits wholly inside.
	const holder = (el) => {
		let best = null;
		for (const g of groups) {
			if (g.el === el || g.el.w * g.el.h <= el.w * el.h || !contains(bounds(g.el), bounds(el))) continue;
			if (!best || g.el.w * g.el.h < best.el.w * best.el.h) best = g;
		}
		return best ? best.id : "";
	};
	for (const n of nodes) n.parent = holder(n.el);
	for (const g of groups) g.parent = holder(g.el);
	const byId = new Map(elements.map((e) => [e.id, e]));
	const edges = [];
	let across = 0;
	let down = 0;
	for (const el of elements) {
		if (!isLinear(el) || !el.from || !el.to || el.from.id === el.to.id || !ids.has(el.from.id) || !ids.has(el.to.id)) continue;
		edges.push({ id: el.id, from: el.from.id, to: el.to.id, label: el.label || "", startHead: !!el.startHead, endHead: !!el.endHead, dash: !!el.dash, thick: el.weight === "l" || el.weight === "xl", el });
		const a = centre(bounds(byId.get(el.from.id)));
		const b = centre(bounds(byId.get(el.to.id)));
		across += Math.abs(b[0] - a[0]);
		down += Math.abs(b[1] - a[1]);
	}
	return { dir: across > down ? "LR" : "TD", mind: isTree(nodes, groups, edges), nodes, groups, edges };
}

/** A mind map: bare lines only, one root, every other thing reached from it by one way. */
function isTree(nodes, groups, edges) {
	if (!edges.length || groups.length || nodes.length !== edges.length + 1 || edges.some((e) => e.startHead || e.endHead)) return false;
	const kids = new Map();
	const into = new Set();
	for (const e of edges) {
		if (into.has(e.to)) return false;
		into.add(e.to);
		if (!kids.has(e.from)) kids.set(e.from, []);
		kids.get(e.from).push(e.to);
	}
	const roots = nodes.filter((n) => !into.has(n.id));
	if (roots.length !== 1) return false;
	let seen = 0;
	const stack = [roots[0].id];
	while (stack.length) {
		seen++;
		stack.push(...(kids.get(stack.pop()) || []));
	}
	return seen === nodes.length;
}

/** Children in the order they sit on the page: down, then across. */
export const byPlace = (a, b) => a.el.y - b.el.y || a.el.x - b.el.x;

// ---- Mermaid, in -------------------------------------------------------------------

export const newGraph = () => ({ dir: "TD", mind: false, placed: false, colors: false, nodes: [], groups: [], edges: [], errors: [] });
