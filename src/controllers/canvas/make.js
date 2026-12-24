// Making things by hand: lines and their ends, shapes and frames, strokes, erasing.
import { anchorPoint } from "../../models/canvas-lines.js";
import { bounds, fitDrawing, fitLine, hitTest, snap } from "../../models/canvas-boxes.js";
import { makeElement, PENS } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { begin, change, els, elsById, end, getEl, select, touch } from "./core.js";
import { anchorAt, r2, snapPoint } from "./aim.js";
import { hand, lastStyle, pointerHooks } from "./hand.js";

/** Starts dragging one end of a line (1 or 2). */
export function startEnd(el, which) {
	begin();
	hand.gesture = { kind: "end", el, which, held: JSON.stringify([el.from, el.to]) };
}

export function doEnd(p) {
	const el = hand.gesture.el;
	const hit = anchorAt(p, new Set([el.id]));
	hand.anchorHint = hit;
	const pt = hit ? hit.point : snapPoint(p);
	const bind = hit ? { id: hit.id, side: hit.side } : null;
	if (hand.gesture.which === 1) {
		el.x1 = pt[0];
		el.y1 = pt[1];
		el.from = bind && (!el.to || el.to.id !== bind.id || el.to.side !== bind.side) ? bind : null;
	} else {
		el.x2 = pt[0];
		el.y2 = pt[1];
		el.to = bind && (!el.from || el.from.id !== bind.id || el.from.side !== bind.side) ? bind : null;
	}
	fitLine(el, elsById());
	touch(el.id);
}

/** A new line or arrow from a point (held to a node when started on one). */
export function startLine(p, type, from) {
	begin();
	const target = from && getEl(from.id);
	if (from && !target) from = null;
	const start = target ? anchorPoint(bounds(target), from.side) : snapPoint(p);
	const el = makeElement(type, { x1: start[0], y1: start[1], x2: start[0], y2: start[1], from: from || null, ...lineStyle(type) });
	el.x = start[0];
	el.y = start[1];
	els().push(el);
	touch(el.id);
	select([el.id]);
	hand.gesture = { kind: "end", el, which: 2, isNew: true, p0: p };
}

const lineStyle = (type) => ({ ...lastStyle.line, endHead: type === "arrow" ? (lastStyle.line.endHead ?? true) : false, startHead: type === "arrow" ? !!lastStyle.line.startHead : false });

export function startBox(p, type, shape) {
	begin();
	const s = snapPoint(p);
	const props = type === "shape" ? { ...lastStyle.shape, shape } : type === "frame" ? { name: `Frame ${els().filter((e) => e.type === "frame").length + 1}` } : {};
	const el = makeElement(type, { x: s[0], y: s[1], w: 1, h: 1, ...props });
	if (type === "frame") els().unshift(el);
	else els().push(el);
	touch(el.id);
	hand.gesture = { kind: "box", el, p0: s };
}

export function doBox(p, shift) {
	const el = hand.gesture.el;
	const q = snapPoint(p);
	let w = q[0] - hand.gesture.p0[0];
	let h = q[1] - hand.gesture.p0[1];
	if (shift) {
		const m = Math.max(Math.abs(w), Math.abs(h));
		w = Math.sign(w || 1) * m;
		h = Math.sign(h || 1) * m;
	}
	el.x = Math.min(hand.gesture.p0[0], hand.gesture.p0[0] + w);
	el.y = Math.min(hand.gesture.p0[1], hand.gesture.p0[1] + h);
	el.w = Math.max(1, Math.abs(w));
	el.h = Math.max(1, Math.abs(h));
	touch(el.id);
}

export function endBox() {
	const el = hand.gesture.el;
	// A tap makes one of the usual size, centered where it was tapped.
	if (el.w < 6 && el.h < 6) {
		const size = el.type === "frame" ? [320, 224] : el.shape === "ellipse" || el.shape === "star" || el.shape === "heart" || el.shape === "kite" || el.shape === "cube" ? [128, 128] : el.shape === "cylinder" ? [112, 144] : [160, 96];
		el.w = size[0];
		el.h = size[1];
		el.x = snap(hand.gesture.p0[0] - size[0] / 2, cv.snap);
		el.y = snap(hand.gesture.p0[1] - size[1] / 2, cv.snap);
	}
	touch(el.id);
	end();
	select([el.id]);
	pointerHooks.setTool("select");
}

// Drawing: a stroke's points, thinned once it's done (Ramer–Douglas–Peucker).
function simplify(pts, eps) {
	if (pts.length <= 6) return pts;
	const n = pts.length / 2;
	const keep = new Uint8Array(n);
	keep[0] = keep[n - 1] = 1;
	const stack = [[0, n - 1]];
	while (stack.length) {
		const [a, b] = stack.pop();
		let best = -1;
		let bestD = eps;
		const ax = pts[a * 2];
		const ay = pts[a * 2 + 1];
		const bx = pts[b * 2];
		const by = pts[b * 2 + 1];
		const len = Math.hypot(bx - ax, by - ay) || 1;
		for (let i = a + 1; i < b; i++) {
			const d = Math.abs((bx - ax) * (ay - pts[i * 2 + 1]) - (ax - pts[i * 2]) * (by - ay)) / len;
			if (d > bestD) {
				bestD = d;
				best = i;
			}
		}
		if (best > 0) {
			keep[best] = 1;
			stack.push([a, best], [best, b]);
		}
	}
	const out = [];
	for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
	return out;
}

export function addPoint(p) {
	const pts = hand.stroke.pts;
	const lx = pts[pts.length - 2];
	const ly = pts[pts.length - 1];
	if (pts.length && Math.hypot(p[0] - lx, p[1] - ly) < 1.2 / cv.view.z) return;
	pts.push(r2(p[0]), r2(p[1]));
}

export function endDraw() {
	const pts = simplify(hand.stroke.pts, 0.6 / cv.view.z);
	hand.stroke = null;
	if (pts.length < 2) return;
	const el = makeElement("draw", { x: 0, y: 0, points: pts, stroke: cv.pen.color, pen: cv.pen.size });
	fitDrawing(el);
	change(() => els().push(el));
}

export function eraseAt(p) {
	const r = PENS[cv.pen.size] / 2 + 6 / cv.view.z;
	const byId = elsById();
	const list = els();
	for (let i = list.length - 1; i >= 0; i--) {
		const el = list[i];
		if (el.type === "draw" && hitTest(el, p, r, byId)) {
			list.splice(i, 1);
			cv.selected.delete(el.id);
			touch(el.id);
		}
	}
}
