// A graph read from code, laid over the page that was there.
import { fitLine } from "../canvas-boxes.js";
import { isLinear, makeElement, newId } from "../canvas.js";
import { normalizeElement } from "../canvas-check.js";
import { NODE_TYPES, SAFE } from "./graph.js";
import { flows, layered, round, sidesFor, sizeOf, tree } from "./layout.js";

const MAX_NODES = 2000;

const clone = (o) => JSON.parse(JSON.stringify(o));

const BRANCH = ["blue", "green", "yellow", "pink", "orange", "teal"];

/** In a mind map, each thing's branch off the root (-1 for the root), for its color. */
function branches(g) {
	const out = new Map();
	const kids = new Map();
	const hasIn = new Set();
	for (const [a, b] of flows(g)) {
		hasIn.add(b);
		if (!kids.has(a)) kids.set(a, []);
		kids.get(a).push(b);
	}
	for (const root of g.nodes.filter((n) => !hasIn.has(n.id))) {
		out.set(root.id, -1);
		(kids.get(root.id) || []).forEach((k, i) => {
			const stack = [k];
			while (stack.length) {
				const id = stack.pop();
				if (out.has(id)) continue;
				out.set(id, i);
				stack.push(...(kids.get(id) || []));
			}
		});
	}
	return out;
}

export function build(old, g, lang, { measure = (s) => String(s).length * 11 } = {}) {
	const prev = new Map(old.map((e) => [e.id, e]));
	const sayable = (e) => !!e && (NODE_TYPES.has(e.type) || e.type === "frame");
	const wasEdge = (e) => isLinear(e) && e.from && e.to && e.from.id !== e.to.id && sayable(prev.get(e.from.id)) && sayable(prev.get(e.to.id));
	g.nodes = g.nodes.slice(0, MAX_NODES);
	// The page's name for each name in the code: its own where it fits, else a new one.
	const ids = new Map();
	const taken = new Set();
	const name = (id, isGroup) => {
		const p = prev.get(id);
		const fits = SAFE.test(id) && !taken.has(id) && (!p || (isGroup ? p.type === "frame" : NODE_TYPES.has(p.type)));
		const out = fits ? id : newId();
		taken.add(out);
		ids.set(id, out);
		return out;
	};
	for (const gr of g.groups) gr.eid = name(gr.id, true);
	for (const n of g.nodes) n.eid = name(n.id, false);
	const was = (x) => prev.get(x.eid);

	const size = new Map(g.nodes.map((n) => [n.id, n.box ? { w: n.box.w, h: n.box.h } : was(n) ? { w: was(n).w, h: was(n).h } : sizeOf(n, measure, g.mind)]));
	let pos;
	if (g.placed) pos = new Map(g.nodes.map((n) => [n.id, { x: n.box.x, y: n.box.y }]));
	else {
		const fresh = g.mind ? tree(g, size) : layered(g, size);
		const kept = g.nodes.filter(was);
		if (!kept.length) pos = fresh;
		else {
			// What was here stays put; a new thing goes where the layout has it
			// from something it is joined to that is already placed.
			pos = new Map(kept.map((n) => [n.id, { x: was(n).x, y: was(n).y }]));
			const near = new Map();
			for (const [a, b] of flows(g)) {
				if (!near.has(a)) near.set(a, []);
				if (!near.has(b)) near.set(b, []);
				near.get(a).push(b);
				near.get(b).push(a);
			}
			const queue = kept.map((n) => n.id);
			while (queue.length) {
				const a = queue.shift();
				for (const b of near.get(a) || []) {
					if (pos.has(b)) continue;
					pos.set(b, { x: round(pos.get(a).x + fresh.get(b).x - fresh.get(a).x), y: round(pos.get(a).y + fresh.get(b).y - fresh.get(a).y) });
					queue.push(b);
				}
			}
			// Joined to nothing here: under what there is.
			const rest = g.nodes.filter((n) => !pos.has(n.id));
			if (rest.length) {
				const left = Math.min(...kept.map((n) => was(n).x));
				const foot = Math.max(...kept.map((n) => was(n).y + was(n).h));
				const fx = Math.min(...rest.map((n) => fresh.get(n.id).x));
				const fy = Math.min(...rest.map((n) => fresh.get(n.id).y));
				for (const n of rest) pos.set(n.id, { x: round(left + fresh.get(n.id).x - fx), y: round(foot + 64 + fresh.get(n.id).y - fy) });
			}
		}
	}

	const made = new Map(); // the page's name -> its element
	const fresh = { frames: [], things: [], lines: [] };
	const branch = g.mind ? branches(g) : null;
	for (const n of g.nodes) {
		const p = was(n);
		const box = { ...pos.get(n.id), ...size.get(n.id) };
		let el;
		if (p) {
			el = clone(p);
			if (g.placed) Object.assign(el, box);
			if ((el.type === "shape" || el.type === "text") && n.text !== undefined) el.text = n.text;
			if (el.type === "shape") {
				// Only what the code changed: a shape these languages have no word for stays as it is.
				if (n.kind !== undefined && n.shape !== "text" && n.kind !== lang.kind(p, g)) el.shape = n.shape;
				// A color is taken when the code gives a new one; saying none leaves it be.
				if (g.colors && n.fill && n.fill !== lang.fill(p)) {
					const c = lang.color(n.fill);
					if (c) Object.assign(el, { fill: c.color, tone: c.tone });
				}
			}
		} else if (n.shape === "text") el = makeElement("text", { id: n.eid, text: n.text ?? n.id, ...box });
		else {
			el = makeElement("shape", { id: n.eid, shape: n.shape || "rectangle", text: n.text ?? n.id, ...box });
			const c = n.fill && lang.color(n.fill);
			if (c) Object.assign(el, { fill: c.color, tone: c.tone, stroke: c.color });
			else if (branch) {
				// A mind map's branches each take a color; the root stands out.
				const k = branch.get(n.id) ?? -1;
				const color = k < 0 ? "violet" : BRANCH[k % BRANCH.length];
				Object.assign(el, { fill: color, stroke: color, weight: k < 0 ? "l" : "m" });
			}
			fresh.things.push(el);
		}
		if (g.folds) {
			if (n.collapsed) el.collapsed = true;
			else delete el.collapsed;
		}
		made.set(n.eid, el);
	}
	// Frames, the innermost first, so an outer one can go round an inner one.
	const depth = (gr) => {
		let d = 0;
		for (let p = gr; p && p.parent && d < 50; p = g.groups.find((x) => x.id === p.parent)) d++;
		return d;
	};
	for (const gr of [...g.groups].sort((a, b) => depth(b) - depth(a))) {
		const p = was(gr);
		let el;
		if (p) {
			el = clone(p);
			if (gr.box) Object.assign(el, gr.box);
			if (gr.name !== undefined) el.name = gr.name;
		} else {
			const inside = [...g.nodes, ...g.groups].filter((x) => x.parent === gr.id && made.has(x.eid)).map((x) => made.get(x.eid));
			const box = gr.box || (inside.length ? around(inside) : { x: 0, y: 0, w: 320, h: 224 });
			el = makeElement("frame", { id: gr.eid, name: gr.name || "Frame", ...box });
			fresh.frames.push(el);
		}
		made.set(gr.eid, el);
	}

	// Lines: one that was between the same two things keeps its look and its sides.
	const pool = new Map();
	for (const e of old) {
		if (!wasEdge(e)) continue;
		const key = g.edgeIds ? e.id : `${e.from.id} ${e.to.id}`;
		if (!pool.has(key)) pool.set(key, []);
		pool.get(key).push(e);
	}
	const take = (key) => (pool.get(key) || []).shift();
	for (const e of g.edges) {
		const a = ids.get(e.from);
		const b = ids.get(e.to);
		if (!made.has(a) || !made.has(b) || a === b) continue;
		let { startHead, endHead } = e;
		let p = g.edgeIds ? take(e.id) : take(`${a} ${b}`);
		if (!p && !g.edgeIds) {
			// Written turned round (an arrow with a head only at its start).
			p = take(`${b} ${a}`);
			if (p) [startHead, endHead] = [endHead, startHead];
		}
		let el;
		if (p) {
			el = clone(p);
			if (g.edgeIds) Object.assign(el, { from: { id: a, side: e.fromSide || p.from.side }, to: { id: b, side: e.toSide || p.to.side } });
		} else {
			const sides = sidesFor(made.get(a), made.get(b), g);
			const color = branch ? BRANCH[Math.max(0, branch.get(e.to) ?? 0) % BRANCH.length] : "ink";
			el = makeElement("arrow", { id: g.edgeIds && SAFE.test(e.id) && !prev.has(e.id) && !taken.has(e.id) ? e.id : newId(), from: { id: a, side: e.fromSide || sides[0] }, to: { id: b, side: e.toSide || sides[1] }, route: g.mind || g.placed ? "curve" : "elbow", stroke: color });
			taken.add(el.id);
			fresh.lines.push(el);
		}
		Object.assign(el, { startHead, endHead, type: startHead || endHead ? "arrow" : "line" });
		if (e.label !== undefined) el.label = e.label;
		if (e.dash !== undefined) el.dash = e.dash;
		if (e.stroke !== undefined) el.stroke = e.stroke;
		if (e.thick !== undefined && e.thick !== (el.weight === "l" || el.weight === "xl")) el.weight = e.thick ? "l" : "m";
		made.set(el.id, el);
	}

	// The page again, in its old order: what the code says, and what it has no words for.
	const out = [...fresh.frames];
	for (const e of old) {
		if (made.has(e.id)) out.push(made.get(e.id));
		else if (!sayable(e) && !wasEdge(e)) out.push(clone(e));
	}
	out.push(...fresh.things, ...fresh.lines);
	const byId = new Map(out.map((e) => [e.id, e]));
	const elements = [];
	for (const e of out) {
		if (isLinear(e)) {
			// A line let go of what is no longer there.
			if (e.from && !byId.has(e.from.id)) e.from = null;
			if (e.to && !byId.has(e.to.id)) e.to = null;
			fitLine(e, byId);
		}
		const clean = normalizeElement(e);
		if (clean) elements.push(clean);
	}
	return elements;
}

/** A frame's box round the things inside it, with room for its name. */
function around(els) {
	const x1 = Math.min(...els.map((e) => e.x));
	const y1 = Math.min(...els.map((e) => e.y));
	const x2 = Math.max(...els.map((e) => e.x + e.w));
	const y2 = Math.max(...els.map((e) => e.y + e.h));
	return { x: x1 - 32, y: y1 - 32, w: x2 - x1 + 64, h: y2 - y1 + 64 };
}
