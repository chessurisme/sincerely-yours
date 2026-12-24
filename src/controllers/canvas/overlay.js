// The marks over the board: what is picked, its handles and nodes, fold buttons,
// guides, and a box, stroke or eraser under way.
import { anchorPoint, linePoints } from "../../models/canvas-lines.js";
import { bounds } from "../../models/canvas-boxes.js";
import { canConnect, isLinear, PENS, SIDES } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { foldMarks, lineBox, linePath, paint, strokePath } from "../../views/canvas/render.js";
import { dom, els, elsById, folded, selectedEls, theme } from "./core.js";
import { r2 } from "./aim.js";
import { hand } from "./hand.js";
import { positionEditor } from "./typing.js";

function nodesMarkup(el, z) {
	const b = bounds(el);
	return SIDES.map((side) => {
		const [x, y] = anchorPoint(b, side);
		const on = hand.anchorHint && hand.anchorHint.id === el.id && hand.anchorHint.side === side;
		return `<circle class="cv-node${on ? " is-on" : ""}" data-node="${side}" data-for="${el.id}" cx="${r2(x)}" cy="${r2(y)}" r="${r2((on ? 6 : 4.5) / z)}" stroke-width="${r2(1.5 / z)}"/><circle class="cv-node-hit" data-node="${side}" data-for="${el.id}" cx="${r2(x)}" cy="${r2(y)}" r="${r2(12 / z)}"/>`;
	}).join("");
}

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
function handlePoint(b, h) {
	const x = h.includes("w") ? b.x : h.includes("e") ? b.x + b.w : b.x + b.w / 2;
	const y = h.includes("n") ? b.y : h.includes("s") ? b.y + b.h : b.y + b.h / 2;
	return [x, y];
}

export function paintOverlay() {
	const z = cv.view.z;
	const byId = elsById();
	let out = "";
	const sel = selectedEls();
	const busy = hand.gesture && ["move", "pan", "pinch"].includes(hand.gesture.kind);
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
		if (hand.hoverId) nodeFor.add(hand.hoverId);
		for (const el of sel) if (!isLinear(el)) nodeFor.add(el.id);
		// A finger has no hover: every node shows, ready to be dragged from.
		if (dom.root.dataset.touch === "1") for (const el of els()) if (canConnect(el) && !folded().hidden.has(el.id)) nodeFor.add(el.id);
	}
	if (hand.anchorHint) nodeFor.add(hand.anchorHint.id);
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
			if (el && (el.collapsed || id === hand.overId || (sel.length === 1 && sel[0].id === id && !joining))) shown.push(el);
		}
		out += foldMarks(shown, fold, { all: true, theme: theme(), z });
	}
	for (const gd of hand.guides) {
		out += "x" in gd ? `<line class="cv-guide" x1="${r2(gd.x)}" x2="${r2(gd.x)}" y1="${r2(gd.y1)}" y2="${r2(gd.y2)}" stroke-width="${r2(1 / z)}"/>` : `<line class="cv-guide" y1="${r2(gd.y)}" y2="${r2(gd.y)}" x1="${r2(gd.x1)}" x2="${r2(gd.x2)}" stroke-width="${r2(1 / z)}"/>`;
	}
	if (hand.marquee) out += `<rect class="cv-marquee" x="${r2(hand.marquee.x)}" y="${r2(hand.marquee.y)}" width="${r2(hand.marquee.w)}" height="${r2(hand.marquee.h)}" stroke-width="${r2(1 / z)}"/>`;
	if (hand.stroke && hand.stroke.pts.length) out += `<path class="cv-live" d="${strokePath(hand.stroke.pts)}" stroke="${paint(cv.pen.color, 0, theme())}" stroke-width="${PENS[cv.pen.size]}"/>`;
	if (hand.eraser) out += `<circle class="cv-eraser" cx="${r2(hand.eraser[0])}" cy="${r2(hand.eraser[1])}" r="${r2(PENS[cv.pen.size] / 2 + 6 / z)}" stroke-width="${r2(1.5 / z)}"/>`;
	dom.overlay.innerHTML = out;
	positionEditor();
}
