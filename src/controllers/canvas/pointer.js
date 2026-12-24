// The Canvas under a finger, a pen or a mouse: picking, moving, resizing,
// making shapes and lines, drawing and erasing, holding arrows to the nodes
// in the middle of a side, panning and pinching. Also the marks drawn over
// the board for what's picked, and typing text in place.
//
// On a phone, a finger dragged on empty board pans it; pressed and held, it
// starts picking: everything it slides over is picked, as with table cells.
import { anchorPoint, lineSides, shapeElbow, tidyRuns, lineEnds, lineMiddle, linePoints } from "../../models/canvas-lines.js";
import { bounds, contains, fitDrawing, fitLine, hitTest, moveBy, overlaps, scaleDrawing, snap } from "../../models/canvas-boxes.js";
import { canConnect, isLinear, makeElement, PENS, SIDES, TEXT_SIZES, TEXT_STYLES } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { foldMarks, LABEL_SIZE, lineBox, lineHeight, linePath, strokePath, textBox, textWidth, wrapText, FONT_STACK, fontWeight, paint } from "../../views/canvas/render.js";
import { $ } from "../../views/dom.js";
import { begin, change, deselect, dom, elsById, els, end, folded, getEl, hooks, panBy, schedule, select, selectedEls, stopFlight, svgRect, theme, toBoard, toScreen, touch, zoomTo } from "./core.js";
import { haptic } from "../../utils/haptics.js";

const HOLD_MS = 380;
const SLOP = 8; // px a finger may wander before a press becomes a drag
let heldAt = 0; // when a long press last opened a menu
let skipClickUntil = 0; // the click from lifting that finger, which would land on the menu
const r2 = (n) => Math.round(n * 100) / 100;

let g = null; // the gesture under way
const pointers = new Map(); // pointerId -> { x, y } on screen
let hoverId = "";
let overId = ""; // the element under the mouse with the Select tool: its fold button shows
let anchorHint = null; // { id, side } the end being dragged would hold to
let marquee = null; // { x, y, w, h } on the board
let live = null; // a stroke being drawn: { pts }
let eraser = null; // the eraser's spot: [x, y]
let spaceDown = false;
let lastTap = { id: "", at: 0, x: 0, y: 0 };
let editing = null; // text being typed in place: { id, field, isNew }
let gapMod = null; // models/canvas-gaps.js, read on the first move: it isn't needed to open the app
let guides = []; // smart-snap guides while moving: [{ x } | { y }] on the board

// What the rest of the Canvas does when a tool finishes, or something is opened.
export const pointerHooks = {
	setTool: () => {},
	openIcon: () => {},
	openComment: () => {},
	openCard: () => {},
	closePops: () => {},
	contextMenu: () => {},
	emptyMenu: () => false, // the empty spot's menu (Paste); false when there's nothing to offer
	copy: () => {}, // Copy, Paste and whether there is something to paste, for the phone's sheet (clipboard.js)
	paste: () => {},
	canPaste: () => false,
	fold: () => {}, // folds a thing shut or opens it (controllers/canvas/fold.js)
	reflow: () => {}, // frames with an auto layout take in what was moved or resized (fold.js)
	layout: () => {}, // gives frames an auto layout and gap, or takes them off (fold.js)
	crop: () => {}, // adjusts which part of a cropped picture shows (controllers/canvas/crop.js)
	organize: () => {}, // sets the branches under a thing in order, as a mind map
};

const tol = () => 6 / cv.view.z;

/** The topmost element at a point on the board. */
function hitAt(p, { connectable = false, skip = null } = {}) {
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
function anchorAt(p, skip) {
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

const snapPoint = (p) => [snap(p[0], cv.snap), snap(p[1], cv.snap)];

// ---- The marks over the board ---------------------------------------------------------

function nodesMarkup(el, z) {
	const b = bounds(el);
	return SIDES.map((side) => {
		const [x, y] = anchorPoint(b, side);
		const on = anchorHint && anchorHint.id === el.id && anchorHint.side === side;
		return `<circle class="cv-node${on ? " is-on" : ""}" data-node="${side}" data-for="${el.id}" cx="${r2(x)}" cy="${r2(y)}" r="${r2((on ? 6 : 4.5) / z)}" stroke-width="${r2(1.5 / z)}"/><circle class="cv-node-hit" data-node="${side}" data-for="${el.id}" cx="${r2(x)}" cy="${r2(y)}" r="${r2(12 / z)}"/>`;
	}).join("");
}

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
function handlePoint(b, h) {
	const x = h.includes("w") ? b.x : h.includes("e") ? b.x + b.w : b.x + b.w / 2;
	const y = h.includes("n") ? b.y : h.includes("s") ? b.y + b.h : b.y + b.h / 2;
	return [x, y];
}

function paintOverlay() {
	const z = cv.view.z;
	const byId = elsById();
	let out = "";
	const sel = selectedEls();
	const busy = g && ["move", "pan", "pinch"].includes(g.kind);
	// With Arrow or Line in hand the round nodes take over, so no square handles.
	const joining = cv.tool === "arrow" || cv.tool === "line";
	for (const el of sel) {
		if (isLinear(el)) {
			const { d, pts } = linePath(el, byId);
			out += `<path class="cv-sel-line" d="${d}" stroke-width="${r2(1.5 / z)}"/>`;
			if (sel.length === 1 && !busy && !el.locked) {
				const a = pts[0];
				const b = pts[pts.length - 1];
				out += `<circle class="cv-handle" data-end="1" cx="${r2(a[0])}" cy="${r2(a[1])}" r="${r2(6 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
				out += `<circle class="cv-handle" data-end="2" cx="${r2(b[0])}" cy="${r2(b[1])}" r="${r2(6 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
				if (el.route === "elbow") {
					// A bar on each straight piece: slide it across to move the piece. One
					// through an end puts in new turns there, so the line can go round more.
					const seg = linePoints(el, byId);
					for (let k = 0; k < seg.length - 1; k++) {
						const [p, q] = [seg[k], seg[k + 1]];
						if (Math.hypot(q[0] - p[0], q[1] - p[1]) * z < 28) continue;
						const across = Math.abs(p[0] - q[0]) < 0.01;
						const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
						const w = (across ? 6 : 18) / z;
						const h = (across ? 18 : 6) / z;
						out += `<rect class="cv-handle cv-handle--split${across ? " is-x" : " is-y"}" data-seg="${k}" x="${r2(m[0] - w / 2)}" y="${r2(m[1] - h / 2)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(3 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
					}
				}
				if (el.route === "arc") {
					const c = pts[1];
					const m = [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4];
					out += `<circle class="cv-handle cv-handle--bend" data-bend="1" cx="${r2(m[0])}" cy="${r2(m[1])}" r="${r2(5 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
				}
			}
		} else if (sel.length > 1) {
			const b = bounds(el);
			out += `<rect class="cv-sel-one" x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(b.w)}" height="${r2(b.h)}" stroke-width="${r2(1 / z)}"/>`;
		}
	}
	const boxed = sel.filter((e) => !isLinear(e));
	if (boxed.length && !(sel.length === 1 && isLinear(sel[0]))) {
		const all = sel.map((e) => (isLinear(e) ? lineBox(e, byId) : bounds(e)));
		const b = all.reduce((a, c) => {
			const x = Math.min(a.x, c.x);
			const y = Math.min(a.y, c.y);
			return { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y };
		});
		const pad = 4 / z;
		out += `<rect class="cv-sel" x="${r2(b.x - pad)}" y="${r2(b.y - pad)}" width="${r2(b.w + pad * 2)}" height="${r2(b.h + pad * 2)}" stroke-width="${r2(1.5 / z)}"/>`;
		const one = sel.length === 1 ? sel[0] : null;
		const resizable = !busy && !joining && !(one && one.type === "comment") && !sel.some((e) => e.locked);
		if (sel.some((e) => e.locked)) out += `<g class="cv-lockmark" transform="translate(${r2(b.x + b.w + pad + 4 / z)} ${r2(b.y - pad - 18 / z)}) scale(${r2(0.6 / z)})"><rect x="-3" y="-3" width="30" height="30" rx="8"/><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></g>`;
		if (resizable) {
			const list = one && one.type === "text" ? ["e", "w"] : HANDLES;
			const s = 9 / z;
			for (const h of list) {
				const [x, y] = handlePoint({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 }, h);
				out += `<rect class="cv-handle" data-handle="${h}" x="${r2(x - s / 2)}" y="${r2(y - s / 2)}" width="${r2(s)}" height="${r2(s)}" rx="${r2(2 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
			}
		}
	}
	// The nodes in the middle of each side, to hold arrows: on the element under
	// the pointer, on the one picked, and on the one an end is being dragged to.
	// Only with the Arrow or Line tool in hand: picking something shows its size handles instead.
	const nodeFor = new Set();
	if (!busy && joining) {
		if (hoverId) nodeFor.add(hoverId);
		for (const el of sel) if (!isLinear(el)) nodeFor.add(el.id);
		// A finger has no hover: every node shows, ready to be dragged from.
		if (dom.root.dataset.touch === "1") for (const el of els()) if (canConnect(el) && !folded().hidden.has(el.id)) nodeFor.add(el.id);
	}
	if (anchorHint) nodeFor.add(anchorHint.id);
	for (const id of nodeFor) {
		const el = byId.get(id);
		if (el && canConnect(el)) out += nodesMarkup(el, z);
	}
	// Fold buttons: always on what is folded shut; on what could fold, when it
	// is under the mouse or picked.
	const fold = folded();
	if (fold.sides.size && !busy) {
		const shown = [];
		for (const id of fold.sides.keys()) {
			const el = byId.get(id);
			if (el && (el.collapsed || id === overId || (sel.length === 1 && sel[0].id === id && !joining))) shown.push(el);
		}
		out += foldMarks(shown, fold, { all: true, theme: theme(), z });
	}
	for (const gd of guides) {
		out += "x" in gd ? `<line class="cv-guide" x1="${r2(gd.x)}" x2="${r2(gd.x)}" y1="${r2(gd.y1)}" y2="${r2(gd.y2)}" stroke-width="${r2(1 / z)}"/>` : `<line class="cv-guide" y1="${r2(gd.y)}" y2="${r2(gd.y)}" x1="${r2(gd.x1)}" x2="${r2(gd.x2)}" stroke-width="${r2(1 / z)}"/>`;
	}
	if (marquee) out += `<rect class="cv-marquee" x="${r2(marquee.x)}" y="${r2(marquee.y)}" width="${r2(marquee.w)}" height="${r2(marquee.h)}" stroke-width="${r2(1 / z)}"/>`;
	if (live && live.pts.length) out += `<path class="cv-live" d="${strokePath(live.pts)}" stroke="${paint(cv.pen.color, 0, theme())}" stroke-width="${PENS[cv.pen.size]}"/>`;
	if (eraser) out += `<circle class="cv-eraser" cx="${r2(eraser[0])}" cy="${r2(eraser[1])}" r="${r2(PENS[cv.pen.size] / 2 + 6 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
	dom.overlay.innerHTML = out;
	positionEditor();
}

// ---- Gestures -------------------------------------------------------------------------

function cancelHold() {
	if (g && g.holdTimer) clearTimeout(g.holdTimer);
}

/** Starts moving what's picked (and what's inside picked frames). */
function startMove(p) {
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
		g = { kind: "locked" };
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
	g = { kind: "move", p0: p, moving, start, box, others };
	// The gaps between things are worked out once the code is in.
	import("../../models/canvas-gaps.js").then((m) => {
		gapMod = m;
		if (g?.others === others) g.gaps = m.existingGaps(others);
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

function doMove(p) {
	let dx = p[0] - g.p0[0];
	let dy = p[1] - g.p0[1];
	// Lining up with other things comes first; the dots after (when Snap is on).
	const smart = cv.snap ? smartSnap(g.box, g.others, g.gaps, dx, dy) : { sx: null, sy: null, guides: [] };
	guides = smart.guides;
	if (smart.sx !== null) dx += smart.sx;
	else if (cv.snap) dx = snap(g.box.x + dx, true) - g.box.x;
	if (smart.sy !== null) dy += smart.sy;
	else if (cv.snap) dy = snap(g.box.y + dy, true) - g.box.y;
	for (const el of g.moving) {
		const s = g.start.get(el.id);
		el.x = s.x;
		el.y = s.y;
		if (isLinear(el)) Object.assign(el, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, runs: s.runs });
		moveBy(el, dx, dy);
		touch(el.id, isLinear(el) ? "line" : "move");
	}
}

function startResize(p, handle) {
	begin();
	const sel = selectedEls();
	const byId = elsById();
	const b0 = sel.map((e) => (isLinear(e) ? lineBox(e, byId) : bounds(e))).reduce((a, c) => {
		const x = Math.min(a.x, c.x);
		const y = Math.min(a.y, c.y);
		return { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y };
	});
	const start = new Map(sel.map((e) => [e.id, JSON.parse(JSON.stringify(e))]));
	g = { kind: "resize", handle, b0, sel, start, p0: p };
}

function doResize(p, shift) {
	const { handle: h, b0 } = g;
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
	const one = g.sel.length === 1 ? g.sel[0] : null;
	const keepRatio = shift || (one && ["icon", "image", "card"].includes(one.type) && !shift) || g.sel.length > 1;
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
	for (const el of g.sel) {
		const s = g.start.get(el.id);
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
			el.y = g.sel.length > 1 ? y1 + (s.y - b0.y) * sy : s.y;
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

/** Starts dragging one end of a line (1 or 2). */
function startEnd(el, which) {
	begin();
	g = { kind: "end", el, which, held: JSON.stringify([el.from, el.to]) };
}

function doEnd(p) {
	const el = g.el;
	const hit = anchorAt(p, new Set([el.id]));
	anchorHint = hit;
	const pt = hit ? hit.point : snapPoint(p);
	const bind = hit ? { id: hit.id, side: hit.side } : null;
	if (g.which === 1) {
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
function startLine(p, type, from) {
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
	g = { kind: "end", el, which: 2, isNew: true, p0: p };
}

// New things take the look last chosen for their kind (controllers/canvas/toolbar.js keeps it).
export const lastStyle = { shape: {}, line: {}, text: {}, icon: {} };
const lineStyle = (type) => ({ ...lastStyle.line, endHead: type === "arrow" ? (lastStyle.line.endHead ?? true) : false, startHead: type === "arrow" ? !!lastStyle.line.startHead : false });

function startBox(p, type, shape) {
	begin();
	const s = snapPoint(p);
	const props = type === "shape" ? { ...lastStyle.shape, shape } : type === "frame" ? { name: `Frame ${els().filter((e) => e.type === "frame").length + 1}` } : {};
	const el = makeElement(type, { x: s[0], y: s[1], w: 1, h: 1, ...props });
	if (type === "frame") els().unshift(el);
	else els().push(el);
	touch(el.id);
	g = { kind: "box", el, p0: s };
}

function doBox(p, shift) {
	const el = g.el;
	const q = snapPoint(p);
	let w = q[0] - g.p0[0];
	let h = q[1] - g.p0[1];
	if (shift) {
		const m = Math.max(Math.abs(w), Math.abs(h));
		w = Math.sign(w || 1) * m;
		h = Math.sign(h || 1) * m;
	}
	el.x = Math.min(g.p0[0], g.p0[0] + w);
	el.y = Math.min(g.p0[1], g.p0[1] + h);
	el.w = Math.max(1, Math.abs(w));
	el.h = Math.max(1, Math.abs(h));
	touch(el.id);
}

function endBox() {
	const el = g.el;
	// A tap makes one of the usual size, centered where it was tapped.
	if (el.w < 6 && el.h < 6) {
		const size = el.type === "frame" ? [320, 224] : el.shape === "ellipse" || el.shape === "star" || el.shape === "heart" || el.shape === "kite" || el.shape === "cube" ? [128, 128] : el.shape === "cylinder" ? [112, 144] : [160, 96];
		el.w = size[0];
		el.h = size[1];
		el.x = snap(g.p0[0] - size[0] / 2, cv.snap);
		el.y = snap(g.p0[1] - size[1] / 2, cv.snap);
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

function addPoint(p) {
	const pts = live.pts;
	const lx = pts[pts.length - 2];
	const ly = pts[pts.length - 1];
	if (pts.length && Math.hypot(p[0] - lx, p[1] - ly) < 1.2 / cv.view.z) return;
	pts.push(r2(p[0]), r2(p[1]));
}

function endDraw() {
	const pts = simplify(live.pts, 0.6 / cv.view.z);
	live = null;
	if (pts.length < 2) return;
	const el = makeElement("draw", { x: 0, y: 0, points: pts, stroke: cv.pen.color, pen: cv.pen.size });
	fitDrawing(el);
	change(() => els().push(el));
}

function eraseAt(p) {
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

function doMarquee(p) {
	const x = Math.min(g.p0[0], p[0]);
	const y = Math.min(g.p0[1], p[1]);
	marquee = { x, y, w: Math.abs(p[0] - g.p0[0]), h: Math.abs(p[1] - g.p0[1]) };
	const byId = elsById();
	const ids = new Set(g.base);
	for (const el of els()) {
		if (folded().hidden.has(el.id)) continue;
		const b = isLinear(el) ? lineBox(el, byId) : bounds(el);
		// A frame is picked only when it's wholly inside; anything else when touched.
		if (el.type === "frame" ? contains(marquee, b) : overlaps(marquee, b)) ids.add(el.id);
	}
	cv.selected = ids;
	schedule();
}

function startPan(e) {
	g = { kind: "pan", c0: [e.clientX, e.clientY], v0: { ...cv.view } };
	dom.root.classList.add("is-panning");
}

function startPinch() {
	const [a, b] = [...pointers.values()];
	if (g && g.kind === "move") end();
	if (g && g.kind === "draw") live = null;
	marquee = null;
	g = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, c0: [(a.x + b.x) / 2, (a.y + b.y) / 2], v0: { ...cv.view } };
}

function doPinch() {
	const [a, b] = [...pointers.values()];
	const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
	const c = [(a.x + b.x) / 2, (a.y + b.y) / 2];
	const rect = svgRect();
	const z = Math.min(6, Math.max(0.1, g.v0.z * (d / g.d0)));
	const wx = (g.c0[0] - rect.left - g.v0.x) / g.v0.z;
	const wy = (g.c0[1] - rect.top - g.v0.y) / g.v0.z;
	cv.view = { x: c[0] - rect.left - wx * z, y: c[1] - rect.top - wy * z, z };
	schedule();
}

// ---- Events ------------------------------------------------------------------------------

function onDown(e) {
	if (e.button === 2) return;
	if (editing) commitEdit();
	pointerHooks.closePops();
	dom.svg.setPointerCapture?.(e.pointerId);
	pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (pointers.size === 2) {
		cancelHold();
		if (g && (g.kind === "box" || g.kind === "end") && g.el) {
			// A second finger: what the first had started is let go.
			end();
		}
		startPinch();
		return;
	}
	if (pointers.size > 2) return;
	const p = toBoard(e.clientX, e.clientY);
	const touchInput = e.pointerType === "touch";
	if (dom.root.dataset.touch !== (touchInput ? "1" : "0")) dom.root.dataset.touch = touchInput ? "1" : "0";
	const t = e.target instanceof Element ? e.target : null;
	// A fold button: shut or open what it leads to (with the hand too, as when presenting).
	const foldBtn = e.button === 0 && t && t.closest("[data-fold]");
	if (foldBtn) {
		pointerHooks.fold(foldBtn.dataset.fold);
		return;
	}
	if (e.button === 1 || spaceDown || cv.tool === "hand") {
		e.preventDefault();
		startPan(e);
		return;
	}
	const tool = cv.tool;
	const node = t && t.closest("[data-node]");
	// A node at the middle of a side: drag out an arrow held to it.
	if (node && (tool === "arrow" || tool === "line")) {
		startLine(p, tool === "line" ? "line" : "arrow", { id: node.dataset.for, side: node.dataset.node });
		return;
	}
	if (tool === "select") {
		const handle = t && t.closest("[data-handle]");
		if (handle) return startResize(p, handle.dataset.handle);
		const endH = t && t.closest("[data-end]");
		if (endH && cv.selected.size === 1) return startEnd(selectedEls()[0], Number(endH.dataset.end));
		const seg = t && t.closest("[data-seg]");
		if (seg && cv.selected.size === 1) {
			const el = selectedEls()[0];
			const shaped = shapeElbow(linePoints(el, elsById()), Number(seg.dataset.seg));
			if (shaped) {
				begin();
				el.runs = shaped.runs;
				el.runsFrom = shaped.runsFrom;
				g = { kind: "split", el, idx: shaped.idx, axis: shaped.idx % 2 ? (shaped.runsFrom === "x" ? 1 : 0) : shaped.runsFrom === "x" ? 0 : 1 };
				touch(el.id);
				return;
			}
		}
		const bend = t && t.closest("[data-bend]");
		if (bend && cv.selected.size === 1) {
			begin();
			g = { kind: "bend", el: selectedEls()[0] };
			return;
		}
		const hit = hitAt(p);
		if (touchInput) {
			// A finger: wait to see whether it taps, drags, or holds.
			g = { kind: "press", hit, p0: p, c0: [e.clientX, e.clientY], at: performance.now() };
			g.holdTimer = setTimeout(() => {
				if (!g || g.kind !== "press") return;
				haptic("press");
				const base = new Set(cv.selected);
				if (g.hit) base.add(g.hit.id);
				const [cx, cy] = g.c0;
				// A hold on a thing opens its menu, as a right-click does; on an
				// empty spot, Paste when something is copied. Dragging on from
				// there still picks things with a box, as before.
				if (g.hit) {
					if (!cv.selected.has(g.hit.id)) select([g.hit.id]);
					heldAt = performance.now();
					g = { kind: "held", p0: g.p0, c0: g.c0, base };
					pointerHooks.contextMenu(cx, cy);
					return;
				}
				if (pointerHooks.emptyMenu(cx, cy, g.p0)) {
					heldAt = performance.now();
					g = { kind: "held", p0: g.p0, c0: g.c0, base };
					return;
				}
				g = { kind: "marquee", p0: g.p0, base, hold: true };
				doMarquee(g.p0);
			}, HOLD_MS);
			return;
		}
		if (hit) {
			if (e.shiftKey || e.metaKey || e.ctrlKey) {
				if (cv.selected.has(hit.id)) {
					cv.selected.delete(hit.id);
					schedule();
					return;
				}
				select([hit.id], { add: true });
			} else if (!cv.selected.has(hit.id)) select([hit.id]);
			g = { kind: "pre-move", hit, p0: p, c0: [e.clientX, e.clientY] };
			return;
		}
		if (!(e.shiftKey || e.metaKey)) deselect();
		g = { kind: "marquee", p0: p, base: new Set(cv.selected) };
		return;
	}
	if (tool === "rectangle" || tool === "ellipse") return startBox(p, "shape", tool);
	if (tool === "frame") return startBox(p, "frame");
	if (tool === "arrow" || tool === "line") {
		const hit = anchorAt(p);
		const inside = hit && hitAt(p, { connectable: true });
		return startLine(p, tool, hit && (inside || hit.d < 14 / cv.view.z) ? { id: hit.id, side: hit.side } : null);
	}
	if (tool === "draw") {
		if (cv.pen.mode === "eraser") {
			begin();
			g = { kind: "erase" };
			eraser = p;
			eraseAt(p);
			schedule();
			return;
		}
		live = { pts: [] };
		addPoint(p);
		g = { kind: "draw" };
		schedule();
		return;
	}
	if (tool === "text") {
		const hit = hitAt(p);
		if (hit && (hit.type === "text" || hit.type === "shape")) {
			select([hit.id]);
			startEdit(hit);
			pointerHooks.setTool("select");
			return;
		}
		const s = snapPoint(p);
		const el = makeElement("text", { x: s[0], y: s[1] - 14, ...lastStyle.text });
		const box = textBox({ ...el, text: " " });
		Object.assign(el, box);
		begin();
		els().push(el);
		touch(el.id);
		select([el.id]);
		pointerHooks.setTool("select");
		startEdit(el, { isNew: true });
		return;
	}
	if (tool === "comment") {
		const hit = hitAt(p);
		if (hit && hit.type === "comment") {
			select([hit.id]);
			pointerHooks.setTool("select");
			pointerHooks.openComment(hit);
			return;
		}
		// The pin goes where the tap was, its middle on the spot.
		const el = makeElement("comment", { x: r2(p[0] - 13), y: r2(p[1] - 13), w: 26, h: 26 });
		begin();
		els().push(el);
		touch(el.id);
		select([el.id]);
		pointerHooks.setTool("select");
		pointerHooks.openComment(el, { isNew: true });
		return;
	}
	if (tool === "icon") {
		pointerHooks.openIcon(snapPoint(p));
		return;
	}
}

// ---- Dragging to an edge: the board comes along -------------------------------------
// Near an edge of the board, what is being dragged (a thing, a size handle, an
// arrow's end, a picking box) carries the board that way, faster the nearer it gets.
const EDGE = 48; // px from the edge where the board starts to move
const EDGE_SPEED = 16; // px a frame, right at the edge
const EDGE_KINDS = new Set(["move", "resize", "end", "bend", "split", "marquee", "box"]);
const edge = { frame: 0, e: null };

function edgePan(e) {
	edge.e = e;
	if (edge.frame) return;
	const tick = () => {
		edge.frame = 0;
		if (!g || !EDGE_KINDS.has(g.kind) || !edge.e) return;
		const r = svgRect();
		const { clientX: x, clientY: y } = edge.e;
		const push = (d) => (d < EDGE ? ((EDGE - Math.max(0, d)) / EDGE) * EDGE_SPEED : 0);
		const vx = push(x - r.left) - push(r.right - x);
		const vy = push(y - r.top) - push(r.bottom - y);
		if (!vx && !vy) return;
		panBy(vx, vy);
		// The dragged thing keeps up with the board (the hand hasn't moved, the board has).
		edge.frame = -1;
		onMove(edge.e);
		edge.frame = requestAnimationFrame(tick);
	};
	edge.frame = requestAnimationFrame(tick);
}

function onMove(e) {
	if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (!g) {
		hover(e);
		return;
	}
	if (g.kind === "pinch") {
		if (pointers.size >= 2) doPinch();
		return;
	}
	if (EDGE_KINDS.has(g.kind)) edgePan(e);
	const p = toBoard(e.clientX, e.clientY);
	switch (g.kind) {
		case "pan":
			cv.view = { ...cv.view, x: g.v0.x + e.clientX - g.c0[0], y: g.v0.y + e.clientY - g.c0[1] };
			schedule();
			break;
		case "press": {
			if (Math.hypot(e.clientX - g.c0[0], e.clientY - g.c0[1]) < SLOP) return;
			cancelHold();
			if (g.hit) {
				if (!cv.selected.has(g.hit.id)) select([g.hit.id]);
				startMove(g.p0);
				doMove(p);
			} else startPan({ clientX: g.c0[0], clientY: g.c0[1] });
			break;
		}
		case "held":
			// The menu is open; a drag from the hold picks with a box instead.
			if (Math.hypot(e.clientX - g.c0[0], e.clientY - g.c0[1]) < SLOP) return;
			pointerHooks.closePops();
			g = { kind: "marquee", p0: g.p0, base: g.base, hold: true };
			doMarquee(p);
			break;
		case "pre-move":
			if (Math.hypot(e.clientX - g.c0[0], e.clientY - g.c0[1]) < 3) return;
			startMove(g.p0);
			doMove(p);
			break;
		case "move":
			doMove(p);
			break;
		case "locked":
			break;
		case "resize":
			doResize(p, e.shiftKey);
			break;
		case "end":
			doEnd(p);
			break;
		case "bend": {
			const el = g.el;
			const [a, b] = [[el.x1, el.y1], [el.x2, el.y2]];
			const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
			const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
			const perp = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
			const off = (p[0] - m[0]) * perp[0] + (p[1] - m[1]) * perp[1];
			el.bend = Math.max(-1, Math.min(1, r2((2 * off) / len)));
			touch(el.id);
			break;
		}
		case "split": {
			// One straight piece of an elbow slides across, where the pointer is.
			const el = g.el;
			const runs = el.runs.slice();
			runs[g.idx] = r2(cv.snap ? snap(p[g.axis], true) : p[g.axis]);
			el.runs = runs;
			touch(el.id);
			break;
		}
		case "box":
			doBox(p, e.shiftKey);
			break;
		case "draw": {
			const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
			for (const ev of evs.length ? evs : [e]) addPoint(toBoard(ev.clientX, ev.clientY));
			schedule();
			break;
		}
		case "erase":
			eraser = p;
			eraseAt(p);
			schedule();
			break;
		case "marquee":
			doMarquee(p);
			break;
	}
}

function onUp(e) {
	pointers.delete(e.pointerId);
	if (!g) return;
	if (g.kind === "pinch") {
		if (pointers.size < 2) {
			g = null;
			// The finger left on the board carries on as a pan.
			const [rest] = [...pointers.entries()];
			if (rest) g = { kind: "pan", c0: [rest[1].x, rest[1].y], v0: { ...cv.view } };
			pointerHooks.closePops();
		}
		return;
	}
	if (pointers.size) return;
	const kind = g.kind;
	cancelHold();
	switch (kind) {
		case "held":
			// The menu opened under the finger: lifting it isn't a pick.
			skipClickUntil = performance.now() + 500;
			break;
		case "press":
			// A tap: pick what's under it, or let go of everything.
			if (g.hit) {
				select([g.hit.id]);
				maybeDoubleTap(g.hit, e);
			} else {
				deselect();
				maybeDoubleTap(null, e);
			}
			break;
		case "pre-move":
			if (!(e.shiftKey || e.metaKey || e.ctrlKey) && cv.selected.size > 1) select([g.hit.id]);
			maybeDoubleTap(g.hit, e);
			break;
		case "move":
		case "resize":
			pointerHooks.reflow(g.kind === "move" ? [...cv.selected] : null);
			end();
			break;
		case "split": {
			// Pieces slid to no length are taken out, with the turns they made.
			const el = g.el;
			Object.assign(el, tidyRuns(...lineEnds(el, elsById()), lineSides(el)));
			touch(el.id);
			end();
			break;
		}
		case "bend":
			end();
			break;
		case "end": {
			const el = g.el;
			const short = Math.hypot(el.x2 - el.x1, el.y2 - el.y1) < 6;
			if (g.isNew && short) {
				// A tap: an arrow of the usual length, unless it was from a node.
				if (el.from) {
					const i = els().indexOf(el);
					if (i >= 0) els().splice(i, 1);
					cv.selected.delete(el.id);
					touch(el.id);
				} else {
					el.x2 = el.x1 + 160;
					el.y2 = el.y1;
					fitLine(el, elsById());
					touch(el.id);
				}
			}
			// Held to another box or side: pieces shaped for the old ones would only tangle.
			if (g.held && g.held !== JSON.stringify([el.from, el.to]) && el.runs && el.runs.length) {
				el.runs = [];
				el.runsFrom = "";
				touch(el.id);
			}
			anchorHint = null;
			end();
			if (g.isNew) pointerHooks.setTool("select");
			break;
		}
		case "box":
			endBox();
			break;
		case "draw":
			endDraw();
			break;
		case "erase":
			eraser = null;
			end();
			break;
		case "marquee":
			marquee = null;
			if (g.hold) pointerHooks.closePops();
			break;
		case "pan":
			dom.root.classList.remove("is-panning");
			break;
	}
	g = null;
	guides = [];
	schedule();
}

function onCancel(e) {
	pointers.delete(e.pointerId);
	if (!g) return;
	cancelHold();
	if (g.kind === "draw") live = null;
	if (["move", "resize", "end", "bend", "split", "box", "erase"].includes(g.kind)) end();
	marquee = null;
	eraser = null;
	anchorHint = null;
	guides = [];
	dom.root.classList.remove("is-panning");
	g = null;
	schedule();
}

function maybeDoubleTap(hit, e) {
	const now = performance.now();
	const id = hit ? hit.id : "";
	const twice = lastTap.id === id && now - lastTap.at < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
	lastTap = { id, at: twice ? 0 : now, x: e.clientX, y: e.clientY };
	if (!twice) return;
	if (!hit) {
		// Twice on empty board: start writing there.
		const s = snapPoint(toBoard(e.clientX, e.clientY));
		const el = makeElement("text", { x: s[0], y: s[1] - 14, ...lastStyle.text });
		Object.assign(el, textBox({ ...el, text: " " }));
		begin();
		els().push(el);
		touch(el.id);
		select([el.id]);
		startEdit(el, { isNew: true });
		return;
	}
	if (hit.type === "text" || hit.type === "shape") startEdit(hit);
	else if (isLinear(hit)) startEdit(hit, { field: "label" });
	else if (hit.type === "frame") startEdit(hit, { field: "name" });
	else if (hit.type === "comment") pointerHooks.openComment(hit);
	else if (hit.type === "card") pointerHooks.openCard(hit);
	else if (hit.type === "icon") pointerHooks.openIcon(null, hit);
	else if (hit.type === "image") pointerHooks.crop(hit);
}

let hoverFrame = 0;
function hover(e) {
	if (e.pointerType !== "mouse") return;
	if (hoverFrame) return;
	hoverFrame = requestAnimationFrame(() => {
		hoverFrame = 0;
		const t = e.target instanceof Element ? e.target : null;
		const onNode = t && t.closest("[data-node]");
		const p = toBoard(e.clientX, e.clientY);
		let id = "";
		if (onNode) id = onNode.dataset.for;
		else if (["arrow", "line"].includes(cv.tool)) {
			const hit = hitAt(p, { connectable: true });
			id = hit ? hit.id : "";
		}
		// While presenting (the hand in use), pointing at a thing still shows its fold button.
		const picking = cv.tool === "select" || cv.present;
		const hit = picking ? hitAt(p) : null;
		const onFold = t && t.closest("[data-fold]");
		dom.root.classList.toggle("is-over", !!hit || !!onNode || !!onFold);
		// The fold button sits just off the thing: it stays while the mouse crosses to it.
		let over = onFold ? onFold.dataset.fold : hit && folded().sides.has(hit.id) ? hit.id : "";
		if (!over && overId && picking) {
			const was = getEl(overId);
			if (was && hitTest({ ...was, type: "image" }, p, 32 / cv.view.z)) over = overId;
		}
		if (over !== overId) {
			overId = over;
			schedule();
		}
		if (cv.tool === "draw" && cv.pen.mode === "eraser") {
			eraser = p;
			schedule();
		}
		if (id !== hoverId) {
			hoverId = id;
			schedule();
		}
	});
}

function onWheel(e) {
	e.preventDefault();
	pointerHooks.closePops();
	if (e.ctrlKey || e.metaKey) {
		// A pinch on a trackpad, or Ctrl + wheel: zoom where the pointer is.
		const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025) * (e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 50 ? 4 : 1));
		zoomTo(cv.view.z * k, e.clientX, e.clientY);
	} else {
		const unit = e.deltaMode === 1 ? 16 : 1;
		panBy(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit);
	}
	positionEditor();
}

// ---- Typing in place --------------------------------------------------------------------

/** Opens the text box over an element: a text's words, a shape's label, a frame's name. */
export function startEdit(el, { isNew = false, field } = {}) {
	if (editing) commitEdit();
	const f = field || (el.type === "frame" ? "name" : "text");
	editing = { id: el.id, field: f, isNew };
	if (!isNew) begin();
	const ta = $("#cv-edit");
	ta.value = el[f] || "";
	ta.hidden = false;
	ta.dataset.kind = el.type === "shape" ? "shape" : f === "name" ? "name" : f === "label" ? "label" : "text";
	markEditing();
	positionEditor();
	requestAnimationFrame(() => {
		ta.focus({ preventScroll: true });
		if (!isNew) ta.select();
	});
	schedule();
}

/**
 * Hides the drawn words of what is being typed in, so only the text box shows
 * them. Run again after each drawing: a new or redrawn node would otherwise show
 * its words under the box, a little off, as a second blurred copy.
 */
function markEditing() {
	if (!editing) return;
	for (const n of dom.layer.querySelectorAll(`[data-el="${editing.id}"], [data-mark="${editing.id}"]`)) n.classList.add("cv-editing");
}

/**
 * Turns bold, italic, underline or strike on or off: for the text being typed
 * in, or else for the picked texts and shapes (on for all unless all have it).
 * Returns whether anything could take it.
 */
export function toggleTextStyle(key) {
	if (!TEXT_STYLES.includes(key)) return false;
	const styled = (e) => e && (e.type === "text" || e.type === "shape");
	if (editing) {
		const el = getEl(editing.id);
		// A frame's name and a line's label keep the plain look.
		if (!styled(el) || editing.field !== "text") return false;
		el[key] = !el[key];
		if (el.type === "text") {
			Object.assign(el, textBox(el));
			lastStyle.text[key] = el[key];
		}
		touch(el.id);
		positionEditor();
		return true;
	}
	const list = selectedEls().filter(styled);
	if (!list.length) return false;
	const on = !list.every((e) => e[key]);
	change(() =>
		list.forEach((e) => {
			e[key] = on;
			if (e.type === "text") Object.assign(e, textBox(e));
		}),
	);
	if (list.some((e) => e.type === "text")) lastStyle.text[key] = on;
	return true;
}

function positionEditor() {
	if (!editing) return;
	const el = getEl(editing.id);
	const ta = $("#cv-edit");
	if (!el) return commitEdit();
	const z = cv.view.z;
	const root = dom.root.getBoundingClientRect();
	const kind = ta.dataset.kind;
	let size = TEXT_SIZES[el.size] || 20;
	let font = el.font || "sans";
	// Labels and frame names are plain; a text's and a shape's words wear their style.
	let style = kind === "text" || kind === "shape" ? el : null;
	let x = el.x;
	let y = el.y;
	let w = el.w;
	let h = el.h;
	if (kind === "name") {
		size = 13;
		font = "sans";
		style = null;
		y = el.y - 22;
		h = 20;
		w = Math.max(160, el.w);
	}
	if (kind === "label") {
		// A line's label: a small box on its middle.
		size = LABEL_SIZE;
		font = "sans";
		style = null;
		const [mx, my] = lineMiddle(el, elsById());
		const lines = String(ta.value || " ").split("\n");
		w = Math.max(96, ...lines.map((l) => textWidth(l, font, size) + 24));
		h = lines.length * lineHeight(size);
		x = mx - w / 2;
		y = my - h / 2;
	}
	const [sx, sy] = toScreen(x, y);
	ta.style.left = `${sx - root.left}px`;
	ta.style.top = `${sy - root.top}px`;
	ta.style.width = `${Math.max(kind === "text" ? 40 : 60, w * z + (kind === "text" ? 24 * z : 0))}px`;
	ta.style.height = `${Math.max(size * 1.4 * z, h * z)}px`;
	ta.style.fontSize = `${size * z}px`;
	ta.style.lineHeight = `${lineHeight(size) * z}px`;
	ta.style.fontFamily = FONT_STACK[font];
	ta.style.fontWeight = String(fontWeight(font, style));
	ta.style.fontStyle = style && style.italic ? "italic" : "normal";
	ta.style.textDecoration = [style && style.underline && "underline", style && style.strike && "line-through"].filter(Boolean).join(" ") || "none";
	ta.style.color = paint(kind === "name" ? "gray" : kind === "label" ? el.stroke : el.textColor || "ink", 0, theme());
	if (kind === "shape") {
		const lines = wrapText(ta.value || " ", font, size, Math.max(10, w - 16), style).length;
		const top = (h - lines * lineHeight(size)) / 2;
		ta.style.paddingTop = `${Math.max(0, top) * z}px`;
		ta.style.paddingInline = `${8 * z}px`;
	} else {
		ta.style.paddingTop = "0";
		ta.style.paddingInline = "0";
	}
}

function onEditInput() {
	if (!editing) return;
	const el = getEl(editing.id);
	if (!el) return;
	const ta = $("#cv-edit");
	el[editing.field] = ta.value;
	if (el.type === "text") Object.assign(el, textBox(el));
	touch(el.id);
	positionEditor();
}

export function commitEdit() {
	if (!editing) return;
	const { id, isNew } = editing;
	editing = null;
	const ta = $("#cv-edit");
	ta.hidden = true;
	ta.blur();
	const el = getEl(id);
	for (const n of dom.layer.querySelectorAll(`[data-el="${id}"], [data-mark="${id}"]`)) n.classList.remove("cv-editing");
	if (el && el.type === "text" && !String(el.text || "").trim()) {
		const i = els().indexOf(el);
		if (i >= 0) els().splice(i, 1);
		cv.selected.delete(id);
		touch(id);
		if (isNew) {
			// Nothing was typed: as if it never was.
			end();
			schedule();
			return;
		}
	} else if (el) {
		if (el.type === "text") Object.assign(el, textBox(el));
		touch(id);
	}
	end();
	schedule();
}
export const isEditing = () => !!editing;
/** The keys (with Ctrl or Cmd; "+" means with Shift too) that style a text. */
export const TEXT_KEYS = { KeyB: "bold", KeyI: "italic", KeyU: "underline", "+KeyX": "strike" };

// ---- Wiring --------------------------------------------------------------------------------

export function initPointer() {
	hooks.overlay = paintOverlay;
	hooks.drawn = markEditing;
	const svg = dom.svg;
	// Grabbing or scrolling the board ends a glide under way (an opened box's close-up).
	svg.addEventListener("pointerdown", stopFlight, true);
	svg.addEventListener("wheel", stopFlight, { capture: true, passive: true });
	svg.addEventListener("pointerdown", onDown);
	svg.addEventListener("pointermove", onMove);
	svg.addEventListener("pointerup", onUp);
	svg.addEventListener("pointercancel", onCancel);
	svg.addEventListener("lostpointercapture", (e) => {
		if (pointers.has(e.pointerId)) onUp(e);
	});
	svg.addEventListener("pointerleave", () => {
		if (eraser && !g) {
			eraser = null;
			schedule();
		}
	});
	svg.addEventListener("wheel", onWheel, { passive: false });
	document.addEventListener(
		"click",
		(e) => {
			if (performance.now() > skipClickUntil) return;
			skipClickUntil = 0;
			e.preventDefault();
			e.stopPropagation();
		},
		true,
	);
	svg.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		// A phone's own long-press menu event: the hold has opened the menu already.
		if (performance.now() - heldAt < 1000) return;
		if (editing) commitEdit();
		const p = toBoard(e.clientX, e.clientY);
		const hit = hitAt(p);
		if (!hit) {
			pointerHooks.closePops();
			pointerHooks.emptyMenu(e.clientX, e.clientY, p);
			return;
		}
		if (!cv.selected.has(hit.id)) select([hit.id]);
		pointerHooks.contextMenu(e.clientX, e.clientY);
	});
	// Safari's own pinch on a trackpad.
	let gz = 1;
	svg.addEventListener("gesturestart", (e) => {
		e.preventDefault();
		gz = cv.view.z;
	});
	svg.addEventListener("gesturechange", (e) => {
		e.preventDefault();
		zoomTo(gz * e.scale, e.clientX, e.clientY);
	});
	const ta = $("#cv-edit");
	ta.addEventListener("input", onEditInput);
	ta.addEventListener("blur", () => setTimeout(() => editing && document.activeElement !== ta && commitEdit(), 0));
	ta.addEventListener("keydown", (e) => {
		e.stopPropagation();
		// Ctrl/Cmd + B, I, U and Shift+X style the words while typing them.
		const style = (e.ctrlKey || e.metaKey) && !e.altKey && TEXT_KEYS[e.shiftKey ? `+${e.code}` : e.code];
		if (style) {
			e.preventDefault();
			toggleTextStyle(style);
			return;
		}
		if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey)) || (e.key === "Enter" && ta.dataset.kind === "name")) {
			e.preventDefault();
			commitEdit();
		}
	});
	document.addEventListener("keydown", (e) => {
		if (e.code === "Space" && !e.repeat && document.documentElement.classList.contains("cv-on") && !(e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]"))) {
			spaceDown = true;
			dom.root.classList.add("is-grab");
			e.preventDefault();
		}
	});
	document.addEventListener("keyup", (e) => {
		if (e.code === "Space") {
			spaceDown = false;
			dom.root.classList.remove("is-grab");
		}
	});
	window.addEventListener("blur", () => {
		spaceDown = false;
		dom.root.classList.remove("is-grab");
	});
}
