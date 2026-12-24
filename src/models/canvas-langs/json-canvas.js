// JSON Canvas, out and in.
import { colorHex } from "../canvas.js";
import { nearestColor } from "./colors.js";
import { newGraph } from "./graph.js";

// https://jsoncanvas.org: nodes (text, file, link, group) with a place and a
// size, and edges between their sides.

const J_SIDE = { t: "top", r: "right", b: "bottom", l: "left" };
const J_SIDE_IN = { top: "t", right: "r", bottom: "b", left: "l" };
const J_PRESET = { red: "1", orange: "2", yellow: "3", green: "4", teal: "5", violet: "6" };
const J_PRESET_IN = Object.fromEntries(Object.entries(J_PRESET).map(([k, v]) => [v, k]));
export const jColor = (name) => J_PRESET[name] || colorHex(name);
export const jColorIn = (raw) => (J_PRESET_IN[raw] ? { color: J_PRESET_IN[raw], tone: "light" } : nearestColor(raw));

export function toJsonCanvas(g, { notes } = {}) {
	const box = (el) => ({ x: Math.round(el.x), y: Math.round(el.y), width: Math.round(el.w), height: Math.round(el.h) });
	const nodes = [];
	for (const gr of g.groups) nodes.push({ id: gr.id, type: "group", ...box(gr.el), label: gr.name });
	for (const n of g.nodes) {
		const note = n.el.type === "card" && notes && notes.get(n.el.noteId);
		const url = note && note.article && /^https?:\/\//i.test(note.article.url || "") ? note.article.url : "";
		const out = url ? { id: n.id, type: "link", ...box(n.el), url } : { id: n.id, type: "text", ...box(n.el), text: n.text };
		if (n.el.type === "shape" && n.el.fill !== "none") out.color = jColor(n.el.fill);
		if (n.el.collapsed) out.collapsed = true;
		nodes.push(out);
	}
	const edges = g.edges.map((e) => {
		const out = { id: e.id, fromNode: e.from, fromSide: J_SIDE[e.el.from.side], toNode: e.to, toSide: J_SIDE[e.el.to.side] };
		if (e.startHead) out.fromEnd = "arrow";
		if (!e.endHead) out.toEnd = "none";
		if (e.el.stroke !== "ink") out.color = jColor(e.el.stroke);
		if (e.label) out.label = e.label;
		return out;
	});
	return JSON.stringify({ nodes, edges }, null, "\t") + "\n";
}

export function fromJsonCanvas(text) {
	const g = newGraph();
	Object.assign(g, { placed: true, colors: true, folds: true, edgeIds: true });
	let doc;
	try {
		doc = JSON.parse(text);
	} catch (e) {
		g.errors.push({ line: 1, why: `this isn't JSON yet (${String(e.message).slice(0, 80)})` });
		g.broken = true;
		return g;
	}
	if (!doc || typeof doc !== "object" || !Array.isArray(doc.nodes)) {
		g.errors.push({ line: 1, why: 'a JSON Canvas has a "nodes" list' });
		g.broken = true;
		return g;
	}
	const num = (v, d) => (Number.isFinite(v) ? v : d);
	const seen = new Set();
	doc.nodes.forEach((n, i) => {
		if (!n || typeof n !== "object" || typeof n.id !== "string" || seen.has(n.id)) return g.errors.push({ line: 1, why: `node ${i + 1} needs an id of its own` });
		seen.add(n.id);
		const at = { x: num(n.x, 0), y: num(n.y, 0), w: Math.max(8, num(n.width, 160)), h: Math.max(8, num(n.height, 64)) };
		if (n.type === "group") return g.groups.push({ id: n.id, name: typeof n.label === "string" ? n.label : "Frame", box: at, parent: "" });
		const words = n.type === "link" ? n.url : n.type === "file" ? String(n.file || "").split("/").pop() : n.text;
		g.nodes.push({ id: n.id, text: typeof words === "string" ? words : "", shape: "rectangle", fill: typeof n.color === "string" ? n.color.toLowerCase() : undefined, collapsed: n.collapsed === true, box: at, parent: "" });
	});
	(Array.isArray(doc.edges) ? doc.edges : []).forEach((e, i) => {
		if (!e || typeof e !== "object" || !seen.has(e.fromNode) || !seen.has(e.toNode)) return g.errors.push({ line: 1, why: `edge ${i + 1} joins a node that isn't there` });
		const c = typeof e.color === "string" ? jColorIn(e.color.toLowerCase()) : null;
		g.edges.push({ id: typeof e.id === "string" ? e.id : "", from: e.fromNode, to: e.toNode, fromSide: J_SIDE_IN[e.fromSide], toSide: J_SIDE_IN[e.toSide], label: typeof e.label === "string" ? e.label : "", startHead: e.fromEnd === "arrow", endHead: e.toEnd !== "none", stroke: c ? c.color : "ink" });
	});
	return g;
}
