// Auto layout for frames: a frame with `layout` set (row, column or grid) keeps
// what is inside it in order, a gap apart, and takes the size that fits. No DOM
// here; controllers/canvas/fold.js asks and moves the things. Loaded with the
// first fold, not with the app.
import { bounds, contains } from "./canvas-boxes.js";
import { isLinear } from "./canvas.js";

export const PAD = 16; // least between a frame's edge and what is inside
export const GAP = 16; // the usual gap between one thing and the next (a frame's `gap` changes it)
export const BAR = 32; // how tall a collapsed frame is

/** The ids a frame holds: what lies inside it, lines drawn free inside included. */
export function held(elements, frame) {
	const box = bounds(frame);
	return elements.filter((e) => e.id !== frame.id && contains(box, bounds(e))).map((e) => e.id);
}

/**
 * The things a frame with a layout sets in order: the ones it was given (`kids`),
 * so nothing joins just by passing over it. A frame from before `kids` was kept
 * takes what lies inside it now, once.
 */
export function kidsOf(elements, frame) {
	if (!Array.isArray(frame.kids)) frame.kids = held(elements, frame);
	const ids = new Set(elements.map((e) => e.id));
	return frame.kids.filter((id) => ids.has(id));
}

/**
 * After things were dragged by hand (`moved`, their ids): one dropped wholly inside
 * a frame with a layout joins it (the smallest, if frames are inside frames), one
 * dragged out of its frame leaves. Only these change who belongs: a thing pushed
 * along by a fold or another layout never joins. Changes the frames' `kids`.
 */
export function joinFrames(elements, moved) {
	const frames = elements.filter((e) => e.type === "frame" && e.layout && !e.collapsed);
	const byId = new Map(elements.map((e) => [e.id, e]));
	for (const id of moved) {
		const e = byId.get(id);
		if (!e || isLinear(e) || e.type === "comment") continue;
		const box = bounds(e);
		const home = frames.filter((f) => f.id !== id && contains(bounds(f), box)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
		for (const f of frames) {
			const kids = kidsOf(elements, f);
			if (f === home && !kids.includes(id)) f.kids = [...kids, id];
			else if (f !== home && kids.includes(id)) f.kids = kids.filter((k) => k !== id);
		}
	}
}

const union = (boxes) => {
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};

const byX = (a, b) => a.box.x - b.box.x || a.box.y - b.box.y;
const byY = (a, b) => a.box.y - b.box.y || a.box.x - b.box.x;

/** The units in the order a layout sets them: a row by x, a column by y, a grid in reading order. */
function arrange(units, mode) {
	if (mode === "row") return [...units].sort(byX);
	if (mode === "column") return [...units].sort(byY);
	// Reading order: rows of things level with each other, left to right inside each.
	const rows = [];
	for (const u of [...units].sort(byY)) {
		const row = rows[rows.length - 1];
		if (row && u.box.y + u.box.h / 2 < row.bottom) row.list.push(u);
		else rows.push({ bottom: u.box.y + u.box.h, list: [u] });
	}
	return rows.flatMap((r) => r.list.sort(byX));
}

/**
 * Where a frame's things go. `ids` is what it holds (see `held`); `hidden` the
 * ids folded away: they take no room, but keep their place in the order (just
 * before the one that follows), so opening them puts them back where they were.
 * A group moves as one block, and a frame inside carries what it holds. The
 * frame's `gap` is the space between things (and sets the padding, if bigger).
 * Returns { moves: Map(id -> [dx, dy]), w, h } (the frame's new size), or null
 * when there is nothing to set in order.
 */
export function layoutFrame(elements, frame, ids, hidden = new Set()) {
	const mode = frame.layout;
	const gap = frame.gap || GAP;
	const pad = Math.max(PAD, gap);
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
		if (!blocks.has(key)) blocks.set(key, { ids: new Set(), shown: [], all: [] });
		const b = blocks.get(key);
		b.ids.add(e.id);
		for (const id of carries.get(e.id) || []) b.ids.add(id);
		b.all.push(bounds(e));
		if (!hidden.has(e.id)) b.shown.push(bounds(e));
	}
	// A group's folded away parts move with it.
	for (const e of mine) if (e.group && blocks.has(e.group)) blocks.get(e.group).ids.add(e.id);
	const units = [];
	for (const b of blocks.values()) {
		const away = !b.shown.length;
		units.push({ ids: [...b.ids], box: union(away ? b.all : b.shown), away });
	}
	if (!units.some((u) => !u.away) || !["row", "column", "grid"].includes(mode)) return null;

	const full = arrange(units, mode);
	const order = full.filter((u) => !u.away);
	const x0 = frame.x + pad;
	const y0 = frame.y + pad;
	const moves = new Map();
	const target = new Map();
	const put = (u, x, y) => {
		target.set(u, [x, y]);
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
			x += u.box.w + gap;
		}
		w = x - gap - frame.x + pad;
		h = Math.max(...order.map((u) => u.box.h)) + pad * 2;
	} else if (mode === "column") {
		let y = y0;
		for (const u of order) {
			put(u, x0, y);
			y += u.box.h + gap;
		}
		w = Math.max(...order.map((u) => u.box.w)) + pad * 2;
		h = y - gap - frame.y + pad;
	} else {
		// The frame's own width decides how many fit across; it grows only for one that is wider.
		const cell = Math.max(...order.map((u) => u.box.w));
		const cols = Math.max(1, Math.floor((frame.w - pad * 2 + gap) / (cell + gap)));
		let y = y0;
		for (let i = 0; i < order.length; i += cols) {
			const row = order.slice(i, i + cols);
			row.forEach((u, c) => put(u, x0 + c * (cell + gap), y));
			y += Math.max(...row.map((u) => u.box.h)) + gap;
		}
		w = Math.max(frame.w, cell + pad * 2);
		h = y - gap - frame.y + pad;
	}
	// What is folded away waits a hair before the one after it (or after the last), so its place in the order holds.
	full.forEach((u, i) => {
		if (!u.away) return;
		const next = full.slice(i + 1).find((v) => !v.away);
		const [tx, ty] = target.get(next || order[order.length - 1]);
		const [dx, dy] = next ? [tx - 1 - u.box.x, ty - 1 - u.box.y] : [tx + 1 - u.box.x, ty + 1 - u.box.y];
		if (dx || dy) for (const id of u.ids) moves.set(id, [dx, dy]);
	});
	return { moves, w, h };
}
