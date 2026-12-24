// The way a line or arrow runs: its ends on the things it holds to, the corners
// of an elbow (shaped by hand or not), an arc, a curve. No DOM.
import { canConnect } from "./canvas.js";

/** The node at the middle of side `side` of a box. */
export function anchorPoint(b, side) {
	if (side === "t") return [b.x + b.w / 2, b.y];
	if (side === "r") return [b.x + b.w, b.y + b.h / 2];
	if (side === "b") return [b.x + b.w / 2, b.y + b.h];
	return [b.x, b.y + b.h / 2];
}

/** How far an elbow goes straight out of a side before it turns. */
export const OUT = 20;

/** What an elbow's route needs to know: the sides its ends hold to, and its pieces if shaped by hand. */
export const lineSides = (el) => ({ from: el.from && el.from.side, to: el.to && el.to.side, runs: el.runs || [], runsFrom: el.runsFrom || "" });

/** Which way a side faces: [dx, dy]. */
export const sideDir = (side) => ({ t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] })[side] || [0, 0];

/** A line's two ends, following the elements they hold to. `byId` finds them. */
export function lineEnds(el, byId) {
	let a = [el.x1, el.y1];
	let b = [el.x2, el.y2];
	const from = el.from && byId && byId.get(el.from.id);
	const to = el.to && byId && byId.get(el.to.id);
	if (from && canConnect(from)) a = anchorPoint(from, el.from.side);
	if (to && canConnect(to)) b = anchorPoint(to, el.to.side);
	return [a, b];
}

/**
 * An elbow's frame: where it has left its start and is about to reach its end
 * (straight out of the sides it holds to, a tangent), and whether its middle
 * run goes across (true) or down.
 */
export function elbowFrame(a, b, sides = {}) {
	const ds = sideDir(sides.from);
	const de = sideDir(sides.to);
	const p1 = sides.from ? [a[0] + ds[0] * OUT, a[1] + ds[1] * OUT] : a;
	const p2 = sides.to ? [b[0] + de[0] * OUT, b[1] + de[1] * OUT] : b;
	const horizontalFirst = sides.from ? ds[0] !== 0 : Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
	return { p1, p2, horizontalFirst };
}

// An elbow is straight pieces, each turning square to the last. One shaped by
// hand keeps where its middle pieces lie (runs); its first and last pieces
// go through its ends, so they follow the boxes they hold to.

export const other = (axis) => (axis === "x" ? "y" : "x");
const at = (p, axis) => (axis === "x" ? p[0] : p[1]);
/** The axis a piece leaving a side lies on: out of the left or right it goes across, at a y. */
const sideAxis = (side) => (side === "l" || side === "r" ? "y" : "x");

/**
 * Every piece of an elbow shaped by hand, in order: { axis, at, end } for the
 * pieces through its ends, { axis, at, stub } for a short piece put in so it
 * still leaves and reaches a side square to it, and { axis, at, i } for its
 * runs (i: which). Null when it has no runs.
 */
export function elbowRuns(a, b, sides = {}) {
	const runs = sides.runs || [];
	if (!runs.length || !sides.runsFrom) return null;
	const free = runs.map((v, i) => ({ axis: i % 2 ? other(sides.runsFrom) : sides.runsFrom, at: v, i }));
	const first = free[0];
	const last = free[free.length - 1];
	const oA = sides.from ? sideAxis(sides.from) : other(first.axis);
	const oB = sides.to ? sideAxis(sides.to) : other(last.axis);
	const list = [{ axis: oA, at: at(a, oA), end: "from" }];
	if (first.axis === oA) {
		const d = sideDir(sides.from);
		list.push({ axis: other(oA), at: at(a, other(oA)) + at(d, other(oA)) * OUT, stub: true });
	}
	list.push(...free);
	if (last.axis === oB) {
		const d = sideDir(sides.to);
		list.push({ axis: other(oB), at: at(b, other(oB)) + at(d, other(oB)) * OUT, stub: true });
	}
	list.push({ axis: oB, at: at(b, oB), end: "to" });
	return list;
}

/** Where two pieces meet. */
const corner = (p, q) => (p.axis === "x" ? [p.at, q.at] : [q.at, p.at]);

/** Points with the repeats and the points in a straight row left out, but never fewer than two. */
function tidy(pts) {
	const clean = [];
	for (const p of pts) {
		const last = clean[clean.length - 1];
		if (last && Math.abs(last[0] - p[0]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01) continue;
		clean.push(p);
	}
	// Both ends on one spot (a line just begun): it still has two, for its arrowheads.
	if (clean.length === 1) clean.push([...clean[0]]);
	for (let i = clean.length - 2; i > 0; i--) {
		const [p, q, r] = [clean[i - 1], clean[i], clean[i + 1]];
		if ((Math.abs(p[0] - q[0]) < 0.01 && Math.abs(q[0] - r[0]) < 0.01) || (Math.abs(p[1] - q[1]) < 0.01 && Math.abs(q[1] - r[1]) < 0.01)) clean.splice(i, 1);
	}
	return clean;
}

/**
 * Shapes an elbow by hand from how it is drawn now (pts), to slide its piece
 * k: { runs, runsFrom, idx (the run that piece is now) }, or null. A piece
 * through an end can't move off it, so sliding one puts two pieces in there:
 * a short one out of the end, and the one that slides.
 */
export function shapeElbow(pts, k) {
	const m = pts.length - 1;
	if (m < 1 || k < 0 || k >= m) return null;
	const segs = [];
	for (let i = 0; i < m; i++) {
		const [p, q] = [pts[i], pts[i + 1]];
		const upright = Math.abs(p[0] - q[0]) < 0.01;
		if (!upright && Math.abs(p[1] - q[1]) >= 0.01) return null; // not square
		segs.push({ axis: upright ? "x" : "y", at: upright ? p[0] : p[1] });
	}
	// The short piece out of an end: OUT long, or half the piece when that is shorter.
	const stub = (seg, from, to) => {
		const ax = other(seg.axis);
		const len = at(to, ax) - at(from, ax);
		return { axis: ax, at: at(from, ax) + Math.sign(len) * Math.min(OUT, Math.abs(len) / 2) };
	};
	let list = segs;
	let idx = k;
	if (m === 1) {
		list = [segs[0], stub(segs[0], pts[0], pts[1]), { ...segs[0] }, stub(segs[0], pts[1], pts[0]), { ...segs[0] }];
		idx = 2;
	} else if (k === 0) {
		list = [segs[0], stub(segs[0], pts[0], pts[1]), { ...segs[0] }, ...segs.slice(1)];
		idx = 2;
	} else if (k === m - 1) {
		list = [...segs.slice(0, -1), { ...segs[m - 1] }, stub(segs[m - 1], pts[m], pts[m - 1]), segs[m - 1]];
		idx = m - 1;
	}
	const r2 = (v) => Math.round(v * 100) / 100;
	return { runs: list.slice(1, -1).map((p) => r2(p.at)), runsFrom: list[1].axis, idx: idx - 1 };
}

/**
 * An elbow's runs with the pieces that came to no length taken out (with the
 * piece after, so the rest still turn in turn): { runs, runsFrom }. With none
 * left, its route is worked out again.
 */
export function tidyRuns(a, b, sides) {
	const list = elbowRuns(a, b, sides);
	if (!list) return { runs: [], runsFrom: "" };
	const free = (p) => p && p.i !== undefined;
	for (let j = 1; j < list.length - 1; j++) {
		if (!free(list[j]) || Math.abs(list[j + 1].at - list[j - 1].at) >= 0.5) continue;
		if (free(list[j + 1])) list.splice(j, 2);
		else if (free(list[j - 1])) list.splice(j - 1, 2);
		else list.splice(j, 1);
		j = 0;
	}
	const runs = list.filter(free);
	return { runs: runs.map((p) => p.at), runsFrom: runs.length ? runs[0].axis : "" };
}

/**
 * The points a line passes through, ends included: two for a straight line,
 * the corners of an elbow, or the start, pull and end of an arc (a curve).
 */
export function routePoints(a, b, route, sides = {}, bend = 0.3, split = 0.5) {
	if (route === "elbow") {
		const shaped = elbowRuns(a, b, sides);
		if (shaped) {
			const pts = [a];
			for (let i = 0; i < shaped.length - 1; i++) pts.push(corner(shaped[i], shaped[i + 1]));
			pts.push(b);
			return tidy(pts);
		}
		const { p1, p2, horizontalFirst } = elbowFrame(a, b, sides);
		// The middle run sits `split` of the way between the two ends (0.5: halfway).
		const mx = p1[0] + (p2[0] - p1[0]) * split;
		const my = p1[1] + (p2[1] - p1[1]) * split;
		const mid = horizontalFirst ? [[mx, p1[1]], [mx, p2[1]]] : [[p1[0], my], [p2[0], my]];
		// Drop points that repeat or sit in a straight run.
		return tidy([a, p1, ...mid, p2, b]);
	}
	if (route === "arc") {
		const mx = (a[0] + b[0]) / 2;
		const my = (a[1] + b[1]) / 2;
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		// The curve's pull: out from the middle, square to the line.
		return [a, [mx - dy * bend, my + dx * bend], b];
	}
	if (route === "curve") {
		// Each end leaves square to the side it holds to; a free end heads
		// along the longer way to the other. The pull grows with the distance.
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const k = Math.max(Math.min(24, len / 2), len * 0.4);
		const across = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
		const free = (p, q) => (across ? [Math.sign(q[0] - p[0]) || 1, 0] : [0, Math.sign(q[1] - p[1]) || 1]);
		const ds = sides.from ? sideDir(sides.from) : free(a, b);
		const de = sides.to ? sideDir(sides.to) : free(b, a);
		return [a, [a[0] + ds[0] * k, a[1] + ds[1] * k], [b[0] + de[0] * k, b[1] + de[1] * k], b];
	}
	return [a, b];
}

/** A line's points as drawn (see routePoints). */
export function linePoints(el, byId) {
	const [a, b] = lineEnds(el, byId);
	return routePoints(a, b, el.route, lineSides(el), el.bend ?? 0.3, el.split ?? 0.5);
}

export const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** How far point p is from the segment a–b. */
export function segDist(p, a, b) {
	const l2 = dist2(a, b);
	if (!l2) return Math.sqrt(dist2(p, a));
	const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2));
	return Math.sqrt(dist2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]));
}

/** Points along a quadratic curve, for hit tests and boxes. */
export function curvePoints(a, c, b, n = 16) {
	const out = [];
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const u = 1 - t;
		out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
	}
	return out;
}

/** Points along a cubic curve (a "curve" line: start, two pulls, end). */
export function cubicPoints(a, c1, c2, b, n = 20) {
	const out = [];
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const u = 1 - t;
		const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
		out.push([k[0] * a[0] + k[1] * c1[0] + k[2] * c2[0] + k[3] * b[0], k[0] * a[1] + k[1] * c1[1] + k[2] * c2[1] + k[3] * b[1]]);
	}
	return out;
}

/** A line as the straight runs it is drawn along (its curves as short steps). */
export function lineTrace(el, byId) {
	const pts = linePoints(el, byId);
	if (el.route === "arc") return curvePoints(pts[0], pts[1], pts[2]);
	if (el.route === "curve") return cubicPoints(pts[0], pts[1], pts[2], pts[3]);
	return pts;
}

/** The point halfway along a line, where its label sits. */
export function lineMiddle(el, byId) {
	const pts = lineTrace(el, byId);
	let total = 0;
	for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
	let left = total / 2;
	for (let i = 1; i < pts.length; i++) {
		const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
		if (d >= left && d > 0) return [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * left) / d, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * left) / d];
		left -= d;
	}
	return pts[0];
}
