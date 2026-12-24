// The Canvas under a finger, a pen or a mouse: hears it, says which gesture it is,
// and pans, pinches and picks. The gestures themselves are in move.js and make.js,
// the marks over the board in overlay.js: docs/wiki/canvas.md.
//
// On a phone, a finger dragged on empty board pans it; pressed and held, it
// starts picking: everything it slides over is picked, as with table cells.
import { lineEnds, linePoints, lineSides, shapeElbow, tidyRuns } from "../../models/canvas-lines.js";
import { bounds, contains, fitLine, hitTest, overlaps, snap } from "../../models/canvas-boxes.js";
import { isLinear, makeElement } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { lineBox, textBox } from "../../views/canvas/render.js";
import { begin, deselect, dom, els, elsById, end, folded, getEl, hooks, panBy, schedule, select, selectedEls, stopFlight, svgRect, toBoard, touch, zoomTo } from "./core.js";
import { haptic } from "../../utils/haptics.js";
import { anchorAt, hitAt, r2, snapPoint } from "./aim.js";
import { hand, lastStyle, pointerHooks, pointers } from "./hand.js";
import { addPoint, doBox, doEnd, endBox, endDraw, eraseAt, startBox, startEnd, startLine } from "./make.js";
import { doMove, doResize, startMove, startResize } from "./move.js";
import { paintOverlay } from "./overlay.js";
import { commitEdit, initTyping, isEditing, markEditing, positionEditor, startEdit } from "./typing.js";

const HOLD_MS = 380;
const SLOP = 8; // px a finger may wander before a press becomes a drag
let heldAt = 0; // when a long press last opened a menu
let skipClickUntil = 0; // the click from lifting that finger, which would land on the menu

let spaceDown = false;
let lastTap = { id: "", at: 0, x: 0, y: 0 };

// ---- Gestures -------------------------------------------------------------------------

function cancelHold() {
	if (hand.gesture && hand.gesture.holdTimer) clearTimeout(hand.gesture.holdTimer);
}

function doMarquee(p) {
	const x = Math.min(hand.gesture.p0[0], p[0]);
	const y = Math.min(hand.gesture.p0[1], p[1]);
	hand.marquee = { x, y, w: Math.abs(p[0] - hand.gesture.p0[0]), h: Math.abs(p[1] - hand.gesture.p0[1]) };
	const byId = elsById();
	const ids = new Set(hand.gesture.base);
	for (const el of els()) {
		if (folded().hidden.has(el.id)) continue;
		const b = isLinear(el) ? lineBox(el, byId) : bounds(el);
		// A frame is picked only when it's wholly inside; anything else when touched.
		if (el.type === "frame" ? contains(hand.marquee, b) : overlaps(hand.marquee, b)) ids.add(el.id);
	}
	cv.selected = ids;
	schedule();
}

function startPan(e) {
	hand.gesture = { kind: "pan", c0: [e.clientX, e.clientY], v0: { ...cv.view } };
	dom.root.classList.add("is-panning");
}

function startPinch() {
	const [a, b] = [...pointers.values()];
	if (hand.gesture && hand.gesture.kind === "move") end();
	if (hand.gesture && hand.gesture.kind === "draw") hand.stroke = null;
	hand.marquee = null;
	hand.gesture = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, c0: [(a.x + b.x) / 2, (a.y + b.y) / 2], v0: { ...cv.view } };
}

function doPinch() {
	const [a, b] = [...pointers.values()];
	const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
	const c = [(a.x + b.x) / 2, (a.y + b.y) / 2];
	const rect = svgRect();
	const z = Math.min(6, Math.max(0.1, hand.gesture.v0.z * (d / hand.gesture.d0)));
	const wx = (hand.gesture.c0[0] - rect.left - hand.gesture.v0.x) / hand.gesture.v0.z;
	const wy = (hand.gesture.c0[1] - rect.top - hand.gesture.v0.y) / hand.gesture.v0.z;
	cv.view = { x: c[0] - rect.left - wx * z, y: c[1] - rect.top - wy * z, z };
	schedule();
}

// ---- Events ------------------------------------------------------------------------------

function onDown(e) {
	if (e.button === 2) return;
	if (isEditing()) commitEdit();
	pointerHooks.closePops();
	dom.svg.setPointerCapture?.(e.pointerId);
	pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (pointers.size === 2) {
		cancelHold();
		if (hand.gesture && (hand.gesture.kind === "box" || hand.gesture.kind === "end") && hand.gesture.el) {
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
				hand.gesture = { kind: "split", el, idx: shaped.idx, axis: shaped.idx % 2 ? (shaped.runsFrom === "x" ? 1 : 0) : shaped.runsFrom === "x" ? 0 : 1 };
				touch(el.id);
				return;
			}
		}
		const bend = t && t.closest("[data-bend]");
		if (bend && cv.selected.size === 1) {
			begin();
			hand.gesture = { kind: "bend", el: selectedEls()[0] };
			return;
		}
		const hit = hitAt(p);
		if (touchInput) {
			// A finger: wait to see whether it taps, drags, or holds.
			hand.gesture = { kind: "press", hit, p0: p, c0: [e.clientX, e.clientY], at: performance.now() };
			hand.gesture.holdTimer = setTimeout(() => {
				if (!hand.gesture || hand.gesture.kind !== "press") return;
				haptic("press");
				const base = new Set(cv.selected);
				if (hand.gesture.hit) base.add(hand.gesture.hit.id);
				const [cx, cy] = hand.gesture.c0;
				// A hold on a thing opens its menu, as a right-click does; on an
				// empty spot, Paste when something is copied. Dragging on from
				// there still picks things with a box, as before.
				if (hand.gesture.hit) {
					if (!cv.selected.has(hand.gesture.hit.id)) select([hand.gesture.hit.id]);
					heldAt = performance.now();
					hand.gesture = { kind: "held", p0: hand.gesture.p0, c0: hand.gesture.c0, base };
					pointerHooks.contextMenu(cx, cy);
					return;
				}
				if (pointerHooks.emptyMenu(cx, cy, hand.gesture.p0)) {
					heldAt = performance.now();
					hand.gesture = { kind: "held", p0: hand.gesture.p0, c0: hand.gesture.c0, base };
					return;
				}
				hand.gesture = { kind: "marquee", p0: hand.gesture.p0, base, hold: true };
				doMarquee(hand.gesture.p0);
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
			hand.gesture = { kind: "pre-move", hit, p0: p, c0: [e.clientX, e.clientY] };
			return;
		}
		if (!(e.shiftKey || e.metaKey)) deselect();
		hand.gesture = { kind: "marquee", p0: p, base: new Set(cv.selected) };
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
			hand.gesture = { kind: "erase" };
			hand.eraser = p;
			eraseAt(p);
			schedule();
			return;
		}
		hand.stroke = { pts: [] };
		addPoint(p);
		hand.gesture = { kind: "draw" };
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
		if (!hand.gesture || !EDGE_KINDS.has(hand.gesture.kind) || !edge.e) return;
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
	if (!hand.gesture) {
		hover(e);
		return;
	}
	if (hand.gesture.kind === "pinch") {
		if (pointers.size >= 2) doPinch();
		return;
	}
	if (EDGE_KINDS.has(hand.gesture.kind)) edgePan(e);
	const p = toBoard(e.clientX, e.clientY);
	switch (hand.gesture.kind) {
		case "pan":
			cv.view = { ...cv.view, x: hand.gesture.v0.x + e.clientX - hand.gesture.c0[0], y: hand.gesture.v0.y + e.clientY - hand.gesture.c0[1] };
			schedule();
			break;
		case "press": {
			if (Math.hypot(e.clientX - hand.gesture.c0[0], e.clientY - hand.gesture.c0[1]) < SLOP) return;
			cancelHold();
			if (hand.gesture.hit) {
				if (!cv.selected.has(hand.gesture.hit.id)) select([hand.gesture.hit.id]);
				startMove(hand.gesture.p0);
				doMove(p);
			} else startPan({ clientX: hand.gesture.c0[0], clientY: hand.gesture.c0[1] });
			break;
		}
		case "held":
			// The menu is open; a drag from the hold picks with a box instead.
			if (Math.hypot(e.clientX - hand.gesture.c0[0], e.clientY - hand.gesture.c0[1]) < SLOP) return;
			pointerHooks.closePops();
			hand.gesture = { kind: "marquee", p0: hand.gesture.p0, base: hand.gesture.base, hold: true };
			doMarquee(p);
			break;
		case "pre-move":
			if (Math.hypot(e.clientX - hand.gesture.c0[0], e.clientY - hand.gesture.c0[1]) < 3) return;
			startMove(hand.gesture.p0);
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
			const el = hand.gesture.el;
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
			const el = hand.gesture.el;
			const runs = el.runs.slice();
			runs[hand.gesture.idx] = r2(cv.snap ? snap(p[hand.gesture.axis], true) : p[hand.gesture.axis]);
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
			hand.eraser = p;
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
	if (!hand.gesture) return;
	if (hand.gesture.kind === "pinch") {
		if (pointers.size < 2) {
			hand.gesture = null;
			// The finger left on the board carries on as a pan.
			const [rest] = [...pointers.entries()];
			if (rest) hand.gesture = { kind: "pan", c0: [rest[1].x, rest[1].y], v0: { ...cv.view } };
			pointerHooks.closePops();
		}
		return;
	}
	if (pointers.size) return;
	const kind = hand.gesture.kind;
	cancelHold();
	switch (kind) {
		case "held":
			// The menu opened under the finger: lifting it isn't a pick.
			skipClickUntil = performance.now() + 500;
			break;
		case "press":
			// A tap: pick what's under it, or let go of everything.
			if (hand.gesture.hit) {
				select([hand.gesture.hit.id]);
				maybeDoubleTap(hand.gesture.hit, e);
			} else {
				deselect();
				maybeDoubleTap(null, e);
			}
			break;
		case "pre-move":
			if (!(e.shiftKey || e.metaKey || e.ctrlKey) && cv.selected.size > 1) select([hand.gesture.hit.id]);
			maybeDoubleTap(hand.gesture.hit, e);
			break;
		case "move":
		case "resize":
			pointerHooks.reflow(hand.gesture.kind === "move" ? [...cv.selected] : null);
			end();
			break;
		case "split": {
			// Pieces slid to no length are taken out, with the turns they made.
			const el = hand.gesture.el;
			Object.assign(el, tidyRuns(...lineEnds(el, elsById()), lineSides(el)));
			touch(el.id);
			end();
			break;
		}
		case "bend":
			end();
			break;
		case "end": {
			const el = hand.gesture.el;
			const short = Math.hypot(el.x2 - el.x1, el.y2 - el.y1) < 6;
			if (hand.gesture.isNew && short) {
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
			if (hand.gesture.held && hand.gesture.held !== JSON.stringify([el.from, el.to]) && el.runs && el.runs.length) {
				el.runs = [];
				el.runsFrom = "";
				touch(el.id);
			}
			hand.anchorHint = null;
			end();
			if (hand.gesture.isNew) pointerHooks.setTool("select");
			break;
		}
		case "box":
			endBox();
			break;
		case "draw":
			endDraw();
			break;
		case "erase":
			hand.eraser = null;
			end();
			break;
		case "marquee":
			hand.marquee = null;
			if (hand.gesture.hold) pointerHooks.closePops();
			break;
		case "pan":
			dom.root.classList.remove("is-panning");
			break;
	}
	hand.gesture = null;
	hand.guides = [];
	schedule();
}

function onCancel(e) {
	pointers.delete(e.pointerId);
	if (!hand.gesture) return;
	cancelHold();
	if (hand.gesture.kind === "draw") hand.stroke = null;
	if (["move", "resize", "end", "bend", "split", "box", "erase"].includes(hand.gesture.kind)) end();
	hand.marquee = null;
	hand.eraser = null;
	hand.anchorHint = null;
	hand.guides = [];
	dom.root.classList.remove("is-panning");
	hand.gesture = null;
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
		if (!over && hand.overId && picking) {
			const was = getEl(hand.overId);
			if (was && hitTest({ ...was, type: "image" }, p, 32 / cv.view.z)) over = hand.overId;
		}
		if (over !== hand.overId) {
			hand.overId = over;
			schedule();
		}
		if (cv.tool === "draw" && cv.pen.mode === "eraser") {
			hand.eraser = p;
			schedule();
		}
		if (id !== hand.hoverId) {
			hand.hoverId = id;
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
		if (hand.eraser && !hand.gesture) {
			hand.eraser = null;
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
		if (isEditing()) commitEdit();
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
	initTyping();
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
