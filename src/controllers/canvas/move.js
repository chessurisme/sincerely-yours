// Moving and resizing what is picked.
import { bounds, contains, fitLine, moveBy, scaleDrawing, snap } from "../../models/canvas-boxes.js";
import { isLinear, TEXT_SIZES } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { lineBox, lineHeight, wrapText } from "../../views/canvas/render.js";
import { begin, els, elsById, folded, selectedEls, svgRect, touch } from "./core.js";
import { hand } from "./hand.js";

let gapMod = null; // models/canvas-gaps.js, read on the first move: it isn't needed to open the app

/** Starts moving what's picked (and what's inside picked frames). */
export function startMove(p) {
	begin();
	const sel = selectedEls();
	const ids = new Set(sel.map((e) => e.id));
	// A frame carries what's inside it.
	for (const f of sel.filter((e) => e.type === "frame")) {
		for (const el of els()) if (!ids.has(el.id) && !isLinear(el) && contains(bounds(f), bounds(el))) ids.add(el.id);
	}
	// A picked line moved without what it holds to lets go of it.
	for (const el of sel) {
		if (!isLinear(el)) continue;
		if (el.from && !ids.has(el.from.id)) el.from = null;
		if (el.to && !ids.has(el.to.id)) el.to = null;
	}
	// Locked things stay put.
	for (const el of els()) if (el.locked) ids.delete(el.id);
	// What a thing has folded away goes where it goes.
	for (const el of sel) for (const id of folded().under.get(el.id) || []) ids.add(id);
	const moving = els().filter((e) => ids.has(e.id) || (isLinear(e) && e.from && e.to && ids.has(e.from.id) && ids.has(e.to.id)));
	const start = new Map(moving.map((e) => [e.id, { x: e.x, y: e.y, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, runs: e.runs }]));
	if (!moving.length) {
		hand.gesture = { kind: "locked" };
		return;
	}
	const boxes = moving.filter((e) => !isLinear(e)).map(bounds);
	const box = boxes.length ? boxes.reduce((a, c) => { const x = Math.min(a.x, c.x); const y = Math.min(a.y, c.y); return { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y }; }) : bounds(moving[0]);
	const movingIds = new Set(moving.map((e) => e.id));
	// What it can line up with: everything else that has a box (not lines, nor the frame it sits in).
	// Only what is on screen: lining up with something out of sight would look like a jump for no reason.
	const r = svgRect();
	const { x: vx, y: vy, z: vz } = cv.view;
	const seen = (b) => b.x + b.w >= -vx / vz && b.y + b.h >= -vy / vz && b.x <= (r.width - vx) / vz && b.y <= (r.height - vy) / vz;
	const others = els()
		.filter((e) => !movingIds.has(e.id) && !isLinear(e) && e.type !== "comment" && !folded().hidden.has(e.id))
		.map(bounds)
		.filter(seen);
	hand.gesture = { kind: "move", p0: p, moving, start, box, others };
	// The gaps between things are worked out once the code is in.
	import("../../models/canvas-gaps.js").then((m) => {
		gapMod = m;
		if (hand.gesture?.others === others) hand.gesture.gaps = m.existingGaps(others);
	});
}

/**
 * Smart snapping: the moving box's edges and middle line up with another
 * thing's edges and middle (an icon lands in the middle of a box), within a
 * few pixels, or keeps a gap that two other things already have
 * (models/canvas-gaps.js). Returns the nudges and the guides to draw.
 */
function smartSnap(box, others, gaps, dx, dy) {
	const reach = 6 / cv.view.z;
	const xs = [box.x + dx, box.x + dx + box.w / 2, box.x + dx + box.w];
	const ys = [box.y + dy, box.y + dy + box.h / 2, box.y + dy + box.h];
	let bestX = null;
	let bestY = null;
	for (const o of others) {
		const oxs = [o.x, o.x + o.w / 2, o.x + o.w];
		const oys = [o.y, o.y + o.h / 2, o.y + o.h];
		for (let i = 0; i < 3; i++) {
			for (let j = 0; j < 3; j++) {
				// Middles snap to middles; edges to edges.
				if ((i === 1) !== (j === 1)) continue;
				const ddx = oxs[j] - xs[i];
				if (Math.abs(ddx) <= reach && (!bestX || Math.abs(ddx) < Math.abs(bestX.d))) bestX = { d: ddx, x: oxs[j], o };
				const ddy = oys[j] - ys[i];
				if (Math.abs(ddy) <= reach && (!bestY || Math.abs(ddy) < Math.abs(bestY.d))) bestY = { d: ddy, y: oys[j], o };
			}
		}
	}
	const nb = { x: box.x + dx + (bestX ? bestX.d : 0), y: box.y + dy + (bestY ? bestY.d : 0), w: box.w, h: box.h };
	const ax = bestX && { x: bestX.x, y1: Math.min(nb.y, bestX.o.y) - 8, y2: Math.max(nb.y + nb.h, bestX.o.y + bestX.o.h) + 8 };
	const ay = bestY && { y: bestY.y, x1: Math.min(nb.x, bestY.o.x) - 8, x2: Math.max(nb.x + nb.w, bestY.o.x + bestY.o.w) + 8 };
	const r = { sx: bestX ? bestX.d : null, sy: bestY ? bestY.d : null, ax, ay };
	return gaps ? gapMod.withGaps(r, box, others, gaps, dx, dy, reach) : { ...r, guides: [ax, ay].filter(Boolean) };
}

export function doMove(p) {
	let dx = p[0] - hand.gesture.p0[0];
	let dy = p[1] - hand.gesture.p0[1];
	// Lining up with other things comes first; the dots after (when Snap is on).
	const smart = cv.snap ? smartSnap(hand.gesture.box, hand.gesture.others, hand.gesture.gaps, dx, dy) : { sx: null, sy: null, guides: [] };
	hand.guides = smart.guides;
	if (smart.sx !== null) dx += smart.sx;
	else if (cv.snap) dx = snap(hand.gesture.box.x + dx, true) - hand.gesture.box.x;
	if (smart.sy !== null) dy += smart.sy;
	else if (cv.snap) dy = snap(hand.gesture.box.y + dy, true) - hand.gesture.box.y;
	for (const el of hand.gesture.moving) {
		const s = hand.gesture.start.get(el.id);
		el.x = s.x;
		el.y = s.y;
		if (isLinear(el)) Object.assign(el, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, runs: s.runs });
		moveBy(el, dx, dy);
		touch(el.id, isLinear(el) ? "line" : "move");
	}
}

export function startResize(p, handle) {
	begin();
	const sel = selectedEls();
	const byId = elsById();
	const b0 = sel.map((e) => (isLinear(e) ? lineBox(e, byId) : bounds(e))).reduce((a, c) => {
		const x = Math.min(a.x, c.x);
		const y = Math.min(a.y, c.y);
		return { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y };
	});
	const start = new Map(sel.map((e) => [e.id, JSON.parse(JSON.stringify(e))]));
	hand.gesture = { kind: "resize", handle, b0, sel, start, p0: p };
}

export function doResize(p, shift) {
	const { handle: h, b0 } = hand.gesture;
	let x1 = b0.x;
	let y1 = b0.y;
	let x2 = b0.x + b0.w;
	let y2 = b0.y + b0.h;
	const px = snap(p[0], cv.snap);
	const py = snap(p[1], cv.snap);
	if (h.includes("w")) x1 = Math.min(px, x2 - 8);
	if (h.includes("e")) x2 = Math.max(px, x1 + 8);
	if (h.includes("n")) y1 = Math.min(py, y2 - 8);
	if (h.includes("s")) y2 = Math.max(py, y1 + 8);
	const one = hand.gesture.sel.length === 1 ? hand.gesture.sel[0] : null;
	const keepRatio = shift || (one && ["icon", "image", "card"].includes(one.type) && !shift) || hand.gesture.sel.length > 1;
	if (keepRatio && h.length === 2 && b0.w && b0.h) {
		const k = Math.max((x2 - x1) / b0.w, (y2 - y1) / b0.h);
		const w = b0.w * k;
		const hh = b0.h * k;
		if (h.includes("w")) x1 = x2 - w;
		else x2 = x1 + w;
		if (h.includes("n")) y1 = y2 - hh;
		else y2 = y1 + hh;
	}
	const sx = (x2 - x1) / (b0.w || 1);
	const sy = (y2 - y1) / (b0.h || 1);
	for (const el of hand.gesture.sel) {
		const s = hand.gesture.start.get(el.id);
		if (isLinear(el)) {
			el.x1 = x1 + (s.x1 - b0.x) * sx;
			el.y1 = y1 + (s.y1 - b0.y) * sy;
			el.x2 = x1 + (s.x2 - b0.x) * sx;
			el.y2 = y1 + (s.y2 - b0.y) * sy;
			if (s.runs && s.runs.length) el.runs = s.runs.map((v, i) => ((i % 2 ? s.runsFrom !== "x" : s.runsFrom === "x") ? x1 + (v - b0.x) * sx : y1 + (v - b0.y) * sy));
			fitLine(el, elsById());
		} else if (el.type === "draw") {
			el.points = s.points.slice();
			el.w = s.w;
			el.h = s.h;
			scaleDrawing(el, Math.max(1, s.w * sx), Math.max(1, s.h * sy));
			el.x = x1 + (s.x - b0.x) * sx;
			el.y = y1 + (s.y - b0.y) * sy;
		} else if (el.type === "text") {
			el.x = x1 + (s.x - b0.x) * sx;
			el.y = hand.gesture.sel.length > 1 ? y1 + (s.y - b0.y) * sy : s.y;
			el.w = Math.max(24, s.w * sx);
			const size = TEXT_SIZES[el.size] || 20;
			el.h = wrapText(el.text || " ", el.font, size, el.w, el).length * lineHeight(size);
		} else if (el.type === "comment") {
			el.x = x1 + (s.x - b0.x) * sx;
			el.y = y1 + (s.y - b0.y) * sy;
		} else {
			el.x = x1 + (s.x - b0.x) * sx;
			el.y = y1 + (s.y - b0.y) * sy;
			el.w = Math.max(8, s.w * sx);
			el.h = Math.max(8, s.h * sy);
		}
		touch(el.id);
	}
}
