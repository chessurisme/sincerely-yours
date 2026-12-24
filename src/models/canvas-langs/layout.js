// Where new things go when the code gives them no place.
import { GRID } from "../canvas.js";
import { centre } from "./graph.js";

export const round = (v) => Math.round(v / GRID) * GRID;
const up = (v) => Math.ceil(v / GRID) * GRID;

/** The size a new thing takes for its words. */
export function sizeOf(n, measure, mind) {
	const lines = String(n.text ?? n.id).split("\n");
	const widest = Math.max(...lines.map(measure));
	if (n.shape === "text") return { w: Math.ceil(Math.max(24, widest) + 4), h: lines.length * 27 };
	let w = up(Math.min(256, Math.max(mind ? 96 : 128, widest + 40)));
	const rows = lines.reduce((k, l) => k + Math.max(1, Math.ceil(measure(l) / (w - 24))), 0);
	let h = up(Math.max(mind ? 48 : 64, rows * 27 + 24));
	if (n.shape === "kite") [w, h] = [up(w * 1.3), up(Math.max(96, h * 1.5))];
	else if (n.shape === "ellipse") [w, h] = n.kind === "circle" ? [Math.max(w, h), Math.max(w, h)] : [up(w * 1.2), up(h * 1.3)];
	else if (n.shape === "cylinder") h += 32;
	else if (["hexagon", "parallelogram", "trapezoid"].includes(n.shape)) w += 32;
	return { w, h };
}

/** Which way each line runs for the layout: [from, to], only between things. */
export function flows(g) {
	const ids = new Set(g.nodes.map((n) => n.id));
	return g.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to).map((e) => (e.startHead && !e.endHead ? [e.to, e.from] : [e.from, e.to]));
}

/**
 * A flowchart's layout, in ranks: a thing sits one rank past the furthest
 * thing that leads to it (a line that loops back is left out of the count),
 * and each rank is ordered and placed under what leads into it.
 */
export function layered(g, size) {
	const ids = g.nodes.map((n) => n.id);
	const out = new Map(ids.map((id) => [id, []]));
	const into = new Map(ids.map((id) => [id, []]));
	const edges = flows(g);
	for (const [a, b] of edges) out.get(a).push(b);
	// Lines that loop back, found by walking from the things nothing leads to.
	const state = new Map();
	const back = new Set();
	const done = [];
	const hasIn = new Set(edges.map((e) => e[1]));
	for (const root of [...ids.filter((id) => !hasIn.has(id)), ...ids]) {
		if (state.get(root)) continue;
		state.set(root, 1);
		const stack = [[root, 0]];
		while (stack.length) {
			const top = stack[stack.length - 1];
			const kids = out.get(top[0]);
			if (top[1] < kids.length) {
				const b = kids[top[1]++];
				if (state.get(b) === 1) back.add(`${top[0]} ${b}`);
				else if (!state.get(b)) {
					state.set(b, 1);
					stack.push([b, 0]);
				}
			} else {
				state.set(top[0], 2);
				done.push(top[0]);
				stack.pop();
			}
		}
	}
	const rank = new Map(ids.map((id) => [id, 0]));
	for (const a of done.reverse()) {
		for (const b of out.get(a)) {
			if (back.has(`${a} ${b}`)) continue;
			into.get(b).push(a);
			rank.set(b, Math.max(rank.get(b), rank.get(a) + 1));
		}
	}
	// A thing nothing leads to waits beside what it leads to, not up at the top.
	for (const id of ids) {
		const next = out.get(id).filter((b) => !back.has(`${id} ${b}`));
		if (!into.get(id).length && next.length) rank.set(id, Math.max(0, Math.min(...next.map((b) => rank.get(b))) - 1));
	}
	const rows = [];
	for (const id of ids) (rows[rank.get(id)] ||= []).push(id);
	for (let r = 0; r < rows.length; r++) rows[r] ||= [];
	const parent = new Map(g.nodes.map((n) => [n.id, n.parent || ""]));
	const order = new Map();
	rows.forEach((row, r) => {
		const was = new Map(row.map((id, k) => [id, k]));
		const want = (id) => {
			const from = into.get(id).filter((p) => order.has(p));
			return from.length && r ? from.reduce((k, p) => k + order.get(p), 0) / from.length : was.get(id);
		};
		row.sort((a, b) => want(a) - want(b) || was.get(a) - was.get(b));
		// Things of one frame stay side by side.
		const first = new Map();
		row.forEach((id, k) => first.has(parent.get(id)) || first.set(parent.get(id), k));
		const at = new Map(row.map((id, k) => [id, k]));
		row.sort((a, b) => first.get(parent.get(a)) - first.get(parent.get(b)) || at.get(a) - at.get(b));
		row.forEach((id, k) => order.set(id, k));
	});
	const flat = g.dir === "LR" || g.dir === "RL";
	const across = (id) => (flat ? size.get(id).h : size.get(id).w); // along a rank
	const deep = (id) => (flat ? size.get(id).w : size.get(id).h); // from rank to rank
	const gap = flat ? 32 : 48;
	const step = (flat ? 96 : 72) + (g.edges.some((e) => e.label) ? 24 : 0);
	const mid = new Map(); // the middle of each thing along its rank
	const settle = (row, wish) => {
		let cursor = -Infinity;
		for (const id of row) {
			const c = Math.max(wish(id) - across(id) / 2, cursor);
			mid.set(id, c + across(id) / 2);
			cursor = c + across(id) + gap;
		}
	};
	const mean = (list, fallback) => (list.length ? list.reduce((k, id) => k + mid.get(id), 0) / list.length : fallback);
	let run = 0;
	rows.forEach((row) =>
		settle(row, (id) => {
			const here = run + across(id) / 2;
			run += across(id) + gap;
			return mean(into.get(id), here);
		}),
	);
	// Then from the foot up: what leads to several things sits over their middle.
	for (let r = rows.length - 2; r >= 0; r--)
		settle(rows[r], (id) =>
			mean(
				out.get(id).filter((b) => !back.has(`${id} ${b}`) && rank.get(b) > r),
				mid.get(id),
			),
		);
	const pos = new Map();
	let far = 0;
	rows.forEach((row) => {
		if (!row.length) return;
		const thick = Math.max(...row.map(deep));
		for (const id of row) {
			const a = mid.get(id) - across(id) / 2;
			const d = far + (thick - deep(id)) / 2;
			let [x, y] = flat ? [d, a] : [a, d];
			if (g.dir === "RL") x = -x - size.get(id).w;
			if (g.dir === "BT") y = -y - size.get(id).h;
			pos.set(id, { x: round(x), y: round(y) });
		}
		far += thick + step;
	});
	return pos;
}

/** A mind map's layout: the root at the left, each branch's children stacked to its right. */
export function tree(g, size) {
	const kids = new Map();
	const hasIn = new Set();
	for (const [a, b] of flows(g)) {
		if (hasIn.has(b)) continue;
		hasIn.add(b);
		if (!kids.has(a)) kids.set(a, []);
		kids.get(a).push(b);
	}
	const gap = 16;
	const tall = new Map();
	const wide = [];
	const seen = new Set();
	const measure = (id, d) => {
		seen.add(id);
		wide[d] = Math.max(wide[d] || 0, size.get(id).w);
		const below = (kids.get(id) || []).filter((k) => !seen.has(k));
		kids.set(id, below);
		const sum = below.reduce((k, c) => k + measure(c, d + 1), 0) + gap * Math.max(0, below.length - 1);
		tall.set(id, Math.max(size.get(id).h, sum));
		return tall.get(id);
	};
	const pos = new Map();
	const colX = (d) => wide.slice(0, d).reduce((k, w) => k + w + 96, 0);
	const place = (id, d, top) => {
		const below = kids.get(id);
		pos.set(id, { x: round(colX(d)), y: round(top + (tall.get(id) - size.get(id).h) / 2) });
		const sum = below.reduce((k, c) => k + tall.get(c), 0) + gap * Math.max(0, below.length - 1);
		let y = top + (tall.get(id) - sum) / 2;
		for (const c of below) {
			place(c, d + 1, y);
			y += tall.get(c) + gap;
		}
	};
	let top = 0;
	for (const n of g.nodes) {
		if (hasIn.has(n.id) || seen.has(n.id)) continue;
		measure(n.id, 0);
		place(n.id, 0, top);
		top += tall.get(n.id) + 48;
	}
	return pos;
}

/** The sides a new line holds to, from where its two ends sit. */
export function sidesFor(a, b, g) {
	const [ax, ay] = centre(a);
	const [bx, by] = centre(b);
	if (g.mind) return bx >= ax ? ["r", "l"] : ["l", "r"];
	if (g.placed) {
		if (Math.abs(bx - ax) >= Math.abs(by - ay)) return bx >= ax ? ["r", "l"] : ["l", "r"];
		return by >= ay ? ["b", "t"] : ["t", "b"];
	}
	if (g.dir === "LR" || g.dir === "RL") {
		const on = g.dir === "LR" ? b.x >= a.x + a.w : b.x + b.w <= a.x;
		const off = g.dir === "LR" ? b.x + b.w <= a.x : b.x >= a.x + a.w;
		if (on) return g.dir === "LR" ? ["r", "l"] : ["l", "r"];
		// A line that loops back goes round by the foot.
		if (off) return ["b", "b"];
		return by >= ay ? ["b", "t"] : ["t", "b"];
	}
	const on = g.dir === "BT" ? b.y + b.h <= a.y : b.y >= a.y + a.h;
	const off = g.dir === "BT" ? b.y >= a.y + a.h : b.y + b.h <= a.y;
	if (on) return g.dir === "BT" ? ["t", "b"] : ["b", "t"];
	if (off) return ["r", "r"];
	return bx >= ax ? ["r", "l"] : ["l", "r"];
}
