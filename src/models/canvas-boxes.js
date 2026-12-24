// Boxes on the board: what a thing covers, what touches it, moving and fitting it.
import { dist2, lineEnds, lineTrace, other, segDist } from "./canvas-lines.js";
import { GRID, isLinear, PENS, WEIGHTS } from "./canvas.js";

/** An element's box on the board: { x, y, w, h }. A line's covers both ends. */
export function bounds(el) {
	if (isLinear(el)) {
		const pts = lineTrace(el);
		const xs = pts.map((p) => p[0]);
		const ys = pts.map((p) => p[1]);
		const x = Math.min(...xs);
		const y = Math.min(...ys);
		return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
	}
	return { x: el.x, y: el.y, w: el.w, h: el.h };
}

/** The box around several elements, or null for none. */
export function boundsOf(els) {
	let x1 = Infinity;
	let y1 = Infinity;
	let x2 = -Infinity;
	let y2 = -Infinity;
	for (const el of els) {
		const b = bounds(el);
		x1 = Math.min(x1, b.x);
		y1 = Math.min(y1, b.y);
		x2 = Math.max(x2, b.x + b.w);
		y2 = Math.max(y2, b.y + b.h);
	}
	return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** A frame's snapped rectangle, with space around its selected elements. */
export function frameAround(box, snapping = false) {
	if (!box) return null;
	const pad = GRID * 2;
	const x = snap(box.x - pad, snapping), y = snap(box.y - pad, snapping);
	return { x, y, w: snap(box.x + box.w + pad, snapping) - x, h: snap(box.y + box.h + pad, snapping) - y };
}

/** Whether point p (board units) touches the element, within `tol`. */
export function hitTest(el, p, tol, byId) {
	if (isLinear(el)) {
		const pts = lineTrace(el, byId);
		for (let i = 1; i < pts.length; i++) if (segDist(p, pts[i - 1], pts[i]) <= tol + WEIGHTS[el.weight || "m"]) return true;
		return false;
	}
	if (el.type === "draw") {
		if (p[0] < el.x - tol || p[1] < el.y - tol || p[0] > el.x + el.w + tol || p[1] > el.y + el.h + tol) return false;
		const pts = el.points;
		const lp = [p[0] - el.x, p[1] - el.y];
		const r = tol + PENS[el.pen || "m"] / 2;
		if (pts.length === 2) return Math.sqrt(dist2(lp, [pts[0], pts[1]])) <= r;
		for (let i = 2; i < pts.length; i += 2) if (segDist(lp, [pts[i - 2], pts[i - 1]], [pts[i], pts[i + 1]]) <= r) return true;
		return false;
	}
	if (el.type === "frame") {
		// A frame is picked by its edge or its name, so what's inside stays easy to reach.
		const inside = p[0] >= el.x + tol && p[1] >= el.y + tol && p[0] <= el.x + el.w - tol && p[1] <= el.y + el.h - tol;
		const onBox = p[0] >= el.x - tol && p[1] >= el.y - 24 - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
		return onBox && (!inside || p[1] < el.y);
	}
	if (el.type === "shape" && el.fill === "none" && !el.text) {
		// An empty outline is picked by its line, or anywhere inside it (easier to grab).
		return p[0] >= el.x - tol && p[1] >= el.y - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
	}
	return p[0] >= el.x - tol && p[1] >= el.y - tol && p[0] <= el.x + el.w + tol && p[1] <= el.y + el.h + tol;
}

/** Whether two boxes overlap. */
export const overlaps = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Whether box `inner` sits wholly inside box `outer`. */
export const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

export const snap = (v, on) => (on ? Math.round(v / GRID) * GRID : v);

/** Moves an element by dx, dy (a drawing's points stay put inside its box). */
export function moveBy(el, dx, dy) {
	el.x += dx;
	el.y += dy;
	if (isLinear(el)) {
		el.x1 += dx;
		el.y1 += dy;
		el.x2 += dx;
		el.y2 += dy;
		if (el.runs && el.runs.length) el.runs = el.runs.map((v, i) => v + (((i % 2 ? other(el.runsFrom) : el.runsFrom) === "x") ? dx : dy));
	}
}

/** A line's box (x, y, w, h) brought up to date with its ends. */
export function fitLine(el, byId) {
	const [a, b] = lineEnds(el, byId);
	el.x1 = a[0];
	el.y1 = a[1];
	el.x2 = b[0];
	el.y2 = b[1];
	const bx = bounds(el);
	el.x = bx.x;
	el.y = bx.y;
	el.w = bx.w;
	el.h = bx.h;
}

/** A drawing's box fitted to its points (which become relative to it). */
export function fitDrawing(el) {
	const pts = el.points;
	if (!pts.length) return el;
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < pts.length; i += 2) {
		minX = Math.min(minX, pts[i]);
		maxX = Math.max(maxX, pts[i]);
		minY = Math.min(minY, pts[i + 1]);
		maxY = Math.max(maxY, pts[i + 1]);
	}
	for (let i = 0; i < pts.length; i += 2) {
		pts[i] = Math.round((pts[i] - minX) * 10) / 10;
		pts[i + 1] = Math.round((pts[i + 1] - minY) * 10) / 10;
	}
	el.x += minX;
	el.y += minY;
	el.w = Math.max(1, maxX - minX);
	el.h = Math.max(1, maxY - minY);
	return el;
}

/** Resizes a drawing's points to a new box size. */
export function scaleDrawing(el, w, h) {
	const sx = el.w ? w / el.w : 1;
	const sy = el.h ? h / el.h : 1;
	for (let i = 0; i < el.points.length; i += 2) {
		el.points[i] *= sx;
		el.points[i + 1] *= sy;
	}
	el.w = w;
	el.h = h;
}

/** Every element on a page that holds to element `id` (lines and arrows). */
export function linesTo(elements, ids) {
	const set = ids instanceof Set ? ids : new Set([ids]);
	return elements.filter((el) => isLinear(el) && ((el.from && set.has(el.from.id)) || (el.to && set.has(el.to.id))));
}
