// What is under a point on the board.
import { anchorPoint } from "../../models/canvas-lines.js";
import { bounds, hitTest, snap } from "../../models/canvas-boxes.js";
import { canConnect, SIDES } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { els, elsById, folded } from "./core.js";

export const r2 = (n) => Math.round(n * 100) / 100;

const tol = () => 6 / cv.view.z;

/** The topmost element at a point on the board. */
export function hitAt(p, { connectable = false, skip = null } = {}) {
	const list = els();
	const byId = elsById();
	const gone = folded().hidden;
	for (let i = list.length - 1; i >= 0; i--) {
		const el = list[i];
		if ((skip && skip.has(el.id)) || gone.has(el.id)) continue;
		if (connectable && !canConnect(el)) continue;
		if (hitTest(el, p, tol(), byId)) return el;
	}
	return null;
}

/**
 * The node an arrow's end should hold to near a point: inside an element,
 * its nearest side; just outside it, a node within reach. Null when none.
 */
export function anchorAt(p, skip) {
	const list = els();
	const reach = 22 / cv.view.z;
	let best = null;
	for (let i = list.length - 1; i >= 0; i--) {
		const el = list[i];
		if (!canConnect(el) || (skip && skip.has(el.id)) || folded().hidden.has(el.id)) continue;
		const b = bounds(el);
		if (p[0] < b.x - reach || p[1] < b.y - reach || p[0] > b.x + b.w + reach || p[1] > b.y + b.h + reach) continue;
		const inside = p[0] >= b.x && p[1] >= b.y && p[0] <= b.x + b.w && p[1] <= b.y + b.h;
		for (const side of SIDES) {
			const a = anchorPoint(b, side);
			const d = Math.hypot(a[0] - p[0], a[1] - p[1]);
			if ((inside || d <= reach) && (!best || d < best.d)) best = { id: el.id, side, point: a, d };
		}
		if (best && inside) return best;
	}
	return best;
}

export const snapPoint = (p) => [snap(p[0], cv.snap), snap(p[1], cv.snap)];
