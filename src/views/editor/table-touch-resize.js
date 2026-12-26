// Sizing a table's column with a finger. prosemirror-tables' columnResizing
// listens to the mouse only (its handle shows on hover), so on a phone a
// column could not be sized at all. Here a finger held on the line between two
// columns (within EDGE px of it, less in a narrow column) grabs that line: the column then follows
// the finger, and letting go keeps the width, saved the same way as a mouse
// drag (a cell's `colwidth`, kept as `.w-C-180` on the table's `{: …}` line).
// The line shows while held (the same handle the mouse sees). Two quick taps on
// it fit the column to its words.
//
// A swipe that starts on a line only scrolls: sizing without the hold changed
// tables by accident (Kyle, December 2026).
//
// It listens before the cell picker (table-touch-select.js), so a hold on a
// line sizes the column instead of picking cells.
import { Plugin } from "prosemirror-state";
import { TableMap, cellAround, columnResizingPluginKey } from "prosemirror-tables";
import { haptic } from "../../utils/haptics.js";
import { COLUMN_MIN, fitColumn, holdWidths, lineOf, setWidths } from "./table-widths.js";

const EDGE = 14; // px either side of a column's line that a finger can grab
const DOUBLE_TAP_MS = 350;
const HOLD_MS = 320; // how long a finger stays on a line to grab it: before the phone's own long press (500)
const SLOP = 8; // px a finger may wander while holding

/** The cell whose right edge is near (x, y): its position, or -1. */
function edgeCellAt(view, target, x, y) {
	const td = target instanceof Element ? target.closest("td, th") : null;
	if (!td || !view.dom.contains(td)) return -1;
	const { left, right } = td.getBoundingClientRect();
	// A narrow column keeps its middle free, so its checkbox can still be tapped.
	const edge = Math.min(EDGE, (right - left) / 4);
	let side = "";
	if (right - x <= edge) side = "right";
	else if (x - left <= edge) side = "left";
	if (!side) return -1;
	let inside;
	try {
		inside = view.posAtDOM(td, 0);
	} catch (_) {
		return -1;
	}
	const $cell = cellAround(view.state.doc.resolve(inside));
	if (!$cell) return -1;
	if (side === "right") return $cell.pos;
	// The left line of a cell is the right line of the one before it.
	const map = TableMap.get($cell.node(-1));
	const start = $cell.start(-1);
	const index = map.map.indexOf($cell.pos - start);
	return index % map.width === 0 ? -1 : start + map.map[index - 1];
}

/** The column's width now, in px: as kept, else as drawn. */
function widthOf(view, pos) {
	const node = view.state.doc.nodeAt(pos);
	const kept = node?.attrs.colwidth && node.attrs.colwidth[node.attrs.colwidth.length - 1];
	if (kept) return kept;
	const dom = view.nodeDOM(pos);
	return dom instanceof HTMLElement ? dom.offsetWidth / (node?.attrs.colspan || 1) : 120;
}

/** Sets the width of the column whose right edge is at the cell at `pos`. */
function setColumnWidth(view, pos, width, { history = true } = {}) {
	const { tablePos, col } = lineOf(view.state.doc, pos);
	const tr = setWidths(view.state.tr, tablePos, { [col]: width });
	if (!tr.docChanged) return;
	if (!history) tr.setMeta("addToHistory", false);
	view.dispatch(tr);
}

class TouchResize {
	constructor(view) {
		this.view = view;
		this.tapped = { pos: -1, at: 0 }; // the last tap on a line
		this.drag = null; // { pos, x0, y0, w0, w, id, held }
		this.timer = 0;
		this.target = null; // the element the finger first pressed
		this.onStart = this.onStart.bind(this);
		this.onMove = this.onMove.bind(this);
		this.onEnd = this.onEnd.bind(this);
		this.onMenu = this.onMenu.bind(this);
		// Capture: before the cell picker. Passive: until the line is held, the touch may still scroll.
		view.dom.addEventListener("touchstart", this.onStart, { capture: true, passive: true });
		view.dom.addEventListener("contextmenu", this.onMenu, { capture: true });
	}

	onStart(e) {
		// A second finger down lets go of the line.
		if (this.drag) return this.onEnd();
		if (!this.view.editable || e.touches.length !== 1) return;
		const t = e.touches[0];
		const pos = edgeCellAt(this.view, e.target, t.clientX, t.clientY);
		if (pos < 0) return;
		e.stopPropagation();
		this.drag = { pos, x0: t.clientX, y0: t.clientY, w0: 0, w: 0, id: t.identifier, held: false };
		this.timer = setTimeout(() => this.grab(), HOLD_MS);
		// A touch's events keep going to the element first pressed, even once a
		// width change has redrawn the cell and taken it off the page: listened
		// to there, since from then on they no longer reach the window.
		this.target = e.target;
		for (const el of [this.target, window]) {
			el.addEventListener("touchmove", this.onMove, { passive: false });
			el.addEventListener("touchend", this.onEnd);
			el.addEventListener("touchcancel", this.onEnd);
		}
	}

	/** Held long enough: the line shows, and follows the finger from here. */
	grab() {
		const d = this.drag;
		if (!d || this.view.isDestroyed) return;
		d.held = true;
		d.w0 = d.w = widthOf(this.view, d.pos);
		this.view.dispatch(this.view.state.tr.setMeta(columnResizingPluginKey, { setHandle: d.pos }));
		this.view.dom.classList.add("pm-col-sizing");
		haptic("press");
	}

	onMove(e) {
		const d = this.drag;
		const t = d && [...e.changedTouches].find((x) => x.identifier === d.id);
		if (!t) return;
		if (!d.held) {
			// A swipe, not a hold: it scrolls.
			if (Math.hypot(t.clientX - d.x0, t.clientY - d.y0) > SLOP) this.letGo();
			return;
		}
		if (e.cancelable) e.preventDefault();
		const w = Math.max(COLUMN_MIN, Math.round(d.w0 + t.clientX - d.x0));
		if (w === d.w) return;
		if (d.w === d.w0) holdWidths(this.view, lineOf(this.view.state.doc, d.pos).tablePos);
		d.w = w;
		// Live, but out of Undo: only the width let go is one step back.
		setColumnWidth(this.view, d.pos, w, { history: false });
	}

	/** The phone's own long-press menu stays away while a line is held. */
	onMenu(e) {
		if (this.drag) e.preventDefault();
	}

	/** Stops following the finger, and gives back what was held. */
	letGo() {
		const d = this.drag;
		this.drag = null;
		clearTimeout(this.timer);
		for (const el of [this.target, window]) {
			if (!el) continue;
			el.removeEventListener("touchmove", this.onMove);
			el.removeEventListener("touchend", this.onEnd);
			el.removeEventListener("touchcancel", this.onEnd);
		}
		this.target = null;
		this.view.dom.classList.remove("pm-col-sizing");
		return d;
	}

	onEnd(e) {
		const d = this.letGo();
		if (!d) return;
		// A tap on a line is its own: it doesn't also press the cell beside it.
		if (e?.type === "touchend" && e.cancelable) e.preventDefault();
		if (d.w !== d.w0) {
			// Back to where it began without a step, then the final width as one Undo step.
			setColumnWidth(this.view, d.pos, Math.round(d.w0), { history: false });
			setColumnWidth(this.view, d.pos, d.w);
		} else if (e?.type === "touchend" && !d.held) {
			const now = performance.now();
			if (this.tapped.pos === d.pos && now - this.tapped.at < DOUBLE_TAP_MS) {
				const { tablePos, col } = lineOf(this.view.state.doc, d.pos);
				fitColumn(this.view, tablePos, col);
				this.tapped = { pos: -1, at: 0 };
			} else this.tapped = { pos: d.pos, at: now };
		}
		if (d.held) this.view.dispatch(this.view.state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
	}

	destroy() {
		this.letGo();
		this.view.dom.removeEventListener("contextmenu", this.onMenu, { capture: true });
		this.view.dom.removeEventListener("touchstart", this.onStart, { capture: true });
	}
}

/** Column sizing by touch. */
export function tableTouchResizePlugin() {
	return new Plugin({ view: (view) => new TouchResize(view) });
}
