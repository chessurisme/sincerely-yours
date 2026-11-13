// Auto layout for frames: a frame with `layout` set (row, column or grid) keeps
// what is inside it in order, a gap apart, and takes the size that fits. No DOM
// here; controllers/canvas/fold.js asks and moves the things. Loaded with the
// first fold, not with the app.
import { bounds, contains, isLinear } from "./canvas.js";

export const PAD = 16; // between a frame's edge and what is inside
export const GAP = 16; // between one thing and the next
export const BAR = 32; // how tall a collapsed frame is

/** The ids a frame holds: what lies inside it, lines drawn free inside included. */
export function held(elements, frame) {
	const box = bounds(frame);
	return elements.filter((e) => e.id !== frame.id && contains(box, bounds(e))).map((e) => e.id);
}

const union = (boxes) => {
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};

/**
 * Where a frame's things go. `ids` is what it holds (see `held`); `hidden` the
 * ids folded away, which are left out of the row. A group moves as one block,
 * and a frame inside carries what it holds. Returns
 * { moves: Map(id -> [dx, dy]), w, h } (the frame's new size), or null when
 * there is nothing to set in order.
 */
export function layoutFrame(elements, frame, ids, hidden = new Set()) {
	const mode = frame.layout;
	const byId = new Map(elements.map((e) => [e.id, e]));
	const mine = ids.map((id) => byId.get(id)).filter(Boolean);
	// What a frame inside carries with it: what lies inside it, and what it has folded away.
	const carries = new Map();
	const carried = new Set();
	for (const g of mine) {
		if (g.type !== "frame") continue;
		const box = bounds(g);
		const set = new Set([...(g.holds || []), ...mine.filter((e) => e.id !== g.id && contains(box, bounds(e))).map((e) => e.id)]);
		carries.set(g.id, set);
		for (const id of set) carried.add(id);
	}
	// One block for each group, or each thing alone. What is locked stays where it is.
	const blocks = new Map();
	for (const e of mine) {
		if (carried.has(e.id) || e.locked || e.type === "comment" || isLinear(e)) continue;
		const key = e.group || e.id;
		if (!blocks.has(key)) blocks.set(key, { ids: new Set(), shown: [] });
		const b = blocks.get(key);
		b.ids.add(e.id);
		for (const id of carries.get(e.id) || []) b.ids.add(id);
		if (!hidden.has(e.id)) b.shown.push(bounds(e));
	}
	// A group's folded away parts move with it.
	for (const e of mine) if (e.group && blocks.has(e.group)) blocks.get(e.group).ids.add(e.id);
	const units = [...blocks.values()].filter((b) => b.shown.length).map((b) => ({ ids: [...b.ids], box: union(b.shown) }));
	if (!units.length || !["row", "column", "grid"].includes(mode)) return null;

	const byX = (a, b) => a.box.x - b.box.x || a.box.y - b.box.y;
	const byY = (a, b) => a.box.y - b.box.y || a.box.x - b.box.x;
	let order;
	if (mode === "row") order = [...units].sort(byX);
	else if (mode === "column") order = [...units].sort(byY);
	else {
		// Reading order: rows of things level with each other, left to right inside each.
		const rows = [];
		for (const u of [...units].sort(byY)) {
			const row = rows[rows.length - 1];
			if (row && u.box.y + u.box.h / 2 < row.bottom) row.list.push(u);
			else rows.push({ bottom: u.box.y + u.box.h, list: [u] });
		}
		order = rows.flatMap((r) => r.list.sort(byX));
	}

	const x0 = frame.x + PAD;
	const y0 = frame.y + PAD;
	const moves = new Map();
	const put = (u, x, y) => {
		const dx = x - u.box.x;
		const dy = y - u.box.y;
		if (dx || dy) for (const id of u.ids) moves.set(id, [dx, dy]);
	};
	let w;
	let h;
	if (mode === "row") {
		let x = x0;
		for (const u of order) {
			put(u, x, y0);
			x += u.box.w + GAP;
		}
		w = x - GAP - frame.x + PAD;
		h = Math.max(...order.map((u) => u.box.h)) + PAD * 2;
	} else if (mode === "column") {
		let y = y0;
		for (const u of order) {
			put(u, x0, y);
			y += u.box.h + GAP;
		}
		w = Math.max(...order.map((u) => u.box.w)) + PAD * 2;
		h = y - GAP - frame.y + PAD;
	} else {
		// The frame's own width decides how many fit across; it grows only for one that is wider.
		const cell = Math.max(...order.map((u) => u.box.w));
		const cols = Math.max(1, Math.floor((frame.w - PAD * 2 + GAP) / (cell + GAP)));
		let y = y0;
		for (let i = 0; i < order.length; i += cols) {
			const row = order.slice(i, i + cols);
			row.forEach((u, c) => put(u, x0 + c * (cell + GAP), y));
			y += Math.max(...row.map((u) => u.box.h)) + GAP;
		}
		w = Math.max(frame.w, cell + PAD * 2);
		h = y - GAP - frame.y + PAD;
	}
	return { moves, w, h };
}
