// Mind maps on the Canvas: a tree of things joined by lines, growing to the
// right. No DOM here. This says how such a tree closes up round a fold, how
// its branches are set in order, and what folds shut with a thing. It is
// loaded with the first fold (controllers/canvas/fold.js), not with the app.

import { canConnect } from "./canvas.js";
import { foldInfo, lineFlow } from "./canvas-folding.js";

/** The held lines of a page, by the thing they leave and the thing they reach. */
function ways(elements) {
	const byId = new Map(elements.map((e) => [e.id, e]));
	const out = new Map();
	const into = new Map();
	for (const line of elements) {
		const flow = lineFlow(line);
		if (!flow || !canConnect(byId.get(flow[0].id)) || !canConnect(byId.get(flow[1].id))) continue;
		const way = { from: flow[0], to: flow[1], line };
		if (!out.has(way.from.id)) out.set(way.from.id, []);
		out.get(way.from.id).push(way);
		if (!into.has(way.to.id)) into.set(way.to.id, []);
		into.get(way.to.id).push(way);
	}
	return { byId, out, into };
}

/**
 * The tree under `top`: each thing's children, in a Map. Null when it isn't
 * a tree (something is reached two ways) or, with `sides`, when a line
 * doesn't leave by the right side and arrive at the left.
 */
function treeUnder(w, top, sides) {
	const kids = new Map();
	const seen = new Set([top]);
	const stack = [top];
	while (stack.length) {
		const a = stack.pop();
		const list = [];
		for (const way of w.out.get(a) || []) {
			const k = way.to.id;
			if (seen.has(k) || w.into.get(k).length !== 1 || (sides && (way.from.side !== "r" || way.to.side !== "l"))) return null;
			seen.add(k);
			list.push(k);
			stack.push(k);
		}
		kids.set(a, list);
	}
	return kids;
}

/**
 * The things under a collapsed thing that have branches of their own: they
 * are folded shut with it, so opening it again shows one step at a time.
 */
export function foldUnder(elements, id) {
	const fold = foldInfo(elements);
	return [...(fold.under.get(id) || [])].filter((k) => fold.sides.has(k));
}

/**
 * A mind map closing up round a fold. When the thing `id` sits in a tree
 * that grows to the right (one root, one way into every other thing, each
 * line leaving by the right side and arriving at the left), this gives the
 * tree's things in view their place down the page again: each parent beside
 * the middle of its children, branches stacked with no gap left by what is
 * folded away. Only y changes, and the root stays where it is. `top` stacks
 * only the branch under that thing. Returns { root, ys: Map(id -> y) }, or
 * null when it isn't such a tree.
 */
export function mindLayout(elements, id, { gap = 16, top = "" } = {}) {
	const w = ways(elements);
	if (!w.out.has(id) && !w.into.has(id)) return null;
	// Up to the root, by the one way in.
	let root = top || id;
	for (let k = 0; !top && w.into.has(root); k++) {
		if (w.into.get(root).length !== 1 || k > elements.length) return null;
		root = w.into.get(root)[0].from.id;
	}
	const kids = treeUnder(w, root, true);
	if (!kids) return null;
	const fold = foldInfo(elements);
	const mid = (k) => w.byId.get(k).y + w.byId.get(k).h / 2;
	// Each thing's children in view, in the order they sit down the page,
	// worked out once; and the things themselves, parents before children.
	const shown = new Map();
	const order = [];
	const walk = [root];
	while (walk.length) {
		const a = walk.pop();
		const list = w.byId.get(a).collapsed ? [] : kids.get(a).filter((k) => !fold.hidden.has(k)).sort((p, q) => mid(p) - mid(q));
		shown.set(a, list);
		order.push(a);
		walk.push(...list);
	}
	// How tall each branch is, children measured before their parent.
	const tall = new Map();
	const below = new Map();
	for (let i = order.length - 1; i >= 0; i--) {
		const a = order[i];
		const list = shown.get(a);
		const sum = list.reduce((k, c) => k + tall.get(c), 0) + gap * Math.max(0, list.length - 1);
		below.set(a, sum);
		tall.set(a, Math.max(w.byId.get(a).h, sum));
	}
	const ys = new Map();
	const todo = [[root, w.byId.get(root).y - (tall.get(root) - w.byId.get(root).h) / 2]];
	while (todo.length) {
		const [a, at] = todo.pop();
		ys.set(a, Math.round(at + (tall.get(a) - w.byId.get(a).h) / 2));
		let y = at + (tall.get(a) - below.get(a)) / 2;
		for (const c of shown.get(a)) {
			todo.push([c, y]);
			y += tall.get(c) + gap;
		}
	}
	return { root, ys };
}

/**
 * Sets the branches under a thing in order, as a mind map: each step of
 * children in a column of its own to the right, stacked evenly, and every
 * line under it leaving by the right side and arriving at the left (so a
 * map joined up by hand becomes one that folds and closes up). The thing
 * itself stays put. Returns { xs: Map(id -> x), ys: Map(id -> y), sides:
 * Map(line id -> { from, to }) }, or null when what is under it isn't a tree.
 */
export function organize(elements, id, { gapX = 96, gap = 16 } = {}) {
	const w = ways(elements);
	const kids = w.byId.has(id) ? treeUnder(w, id, false) : null;
	if (!kids || !kids.get(id).length) return null;
	// How far out each thing is, and how wide each column must be.
	const step = new Map([[id, 0]]);
	const wide = [];
	const sides = new Map();
	const queue = [id];
	for (let i = 0; i < queue.length; i++) {
		const a = queue[i];
		const d = step.get(a);
		wide[d] = Math.max(wide[d] || 0, w.byId.get(a).w);
		for (const way of w.out.get(a) || []) {
			step.set(way.to.id, d + 1);
			queue.push(way.to.id);
			// The line may be written the other way round (a head only at its start).
			sides.set(way.line.id, { from: way.line.from === way.from ? "r" : "l", to: way.line.to === way.to ? "l" : "r" });
		}
	}
	const left = [w.byId.get(id).x];
	for (let d = 1; d < wide.length; d++) left[d] = left[d - 1] + wide[d - 1] + gapX;
	const xs = new Map();
	for (const [k, d] of step) if (d) xs.set(k, left[d]);
	// Stacked as a mind map: the branch first, then the whole map round it where it is one.
	let next = elements.map((e) => (xs.has(e.id) ? { ...e, x: xs.get(e.id) } : sides.has(e.id) ? { ...e, from: { ...e.from, side: sides.get(e.id).from }, to: { ...e.to, side: sides.get(e.id).to } } : e));
	const ys = new Map();
	for (const top of [id, ""]) {
		const plan = mindLayout(next, id, { gap, top });
		if (!plan) continue;
		for (const [k, y] of plan.ys) ys.set(k, y);
		next = next.map((e) => (plan.ys.has(e.id) ? { ...e, y: plan.ys.get(e.id) } : e));
	}
	return { xs, ys, sides };
}
