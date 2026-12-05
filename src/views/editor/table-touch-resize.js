// Sizing a table's column with a finger. prosemirror-tables' columnResizing
// listens to the mouse only (its handle shows on hover), so on a phone a
// column could not be sized at all. Here a press on the line between two
// columns (within EDGE px of it) grabs that line: the column follows the
// finger, and letting go keeps the width, saved the same way as a mouse
// drag (a cell's `colwidth`, kept as `.w-C-180` on the table's `{: …}` line).
// The line shows while held (the same handle the mouse sees).
//
// It listens before the cell picker (table-touch-select.js), so a press on a
// line sizes the column instead of picking cells or scrolling the table.
import { Plugin } from "prosemirror-state";
import { TableMap, cellAround, columnResizingPluginKey } from "prosemirror-tables";
import { haptic } from "../../utils/haptics.js";

const EDGE = 14; // px either side of a column's line that a finger can grab

/** The cell whose right edge is near (x, y): its position, or -1. */
function edgeCellAt(view, target, x, y) {
	const td = target instanceof Element ? target.closest("td, th") : null;
	if (!td || !view.dom.contains(td)) return -1;
	const { left, right } = td.getBoundingClientRect();
	let side = "";
	if (right - x <= EDGE) side = "right";
	else if (x - left <= EDGE) side = "left";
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

/** Sets every cell in the column of the cell at `pos` to `width` (as prosemirror-tables does). */
function setColumnWidth(view, pos, width, { history = true } = {}) {
	const $cell = view.state.doc.resolve(pos);
	const table = $cell.node(-1);
	const map = TableMap.get(table);
	const start = $cell.start(-1);
	const col = map.colCount($cell.pos - start) + $cell.nodeAfter.attrs.colspan - 1;
	const tr = view.state.tr;
	for (let row = 0; row < map.height; row++) {
		const at = row * map.width + col;
		if (row && map.map[at] === map.map[at - map.width]) continue;
		const cellPos = map.map[at];
		const attrs = table.nodeAt(cellPos).attrs;
		const index = attrs.colspan === 1 ? 0 : col - map.colCount(cellPos);
		if (attrs.colwidth && attrs.colwidth[index] === width) continue;
		const colwidth = attrs.colwidth ? attrs.colwidth.slice() : Array(attrs.colspan).fill(0);
		colwidth[index] = width;
		tr.setNodeMarkup(start + cellPos, null, { ...attrs, colwidth });
	}
	if (!tr.docChanged) return;
	if (!history) tr.setMeta("addToHistory", false);
	view.dispatch(tr);
}

class TouchResize {
	constructor(view, minWidth) {
		this.view = view;
		this.minWidth = minWidth;
		this.drag = null; // { pos, x0, w0, w, id }
		this.target = null; // the element the finger first pressed
		this.onStart = this.onStart.bind(this);
		this.onMove = this.onMove.bind(this);
		this.onEnd = this.onEnd.bind(this);
		// Capture: before the cell picker and before the table's sideways scroll.
		view.dom.addEventListener("touchstart", this.onStart, { capture: true, passive: false });
	}

	onStart(e) {
		if (!this.view.editable || e.touches.length !== 1) return;
		const t = e.touches[0];
		const pos = edgeCellAt(this.view, e.target, t.clientX, t.clientY);
		if (pos < 0) return;
		e.preventDefault();
		e.stopPropagation();
		const w0 = widthOf(this.view, pos);
		this.drag = { pos, x0: t.clientX, w0, w: w0, id: t.identifier };
		this.view.dispatch(this.view.state.tr.setMeta(columnResizingPluginKey, { setHandle: pos }));
		this.view.dom.classList.add("pm-col-sizing");
		haptic("press");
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

	onMove(e) {
		const d = this.drag;
		const t = d && [...e.changedTouches].find((x) => x.identifier === d.id);
		if (!t) return;
		e.preventDefault();
		const w = Math.max(this.minWidth, Math.round(d.w0 + t.clientX - d.x0));
		if (w === d.w) return;
		d.w = w;
		// Live, but out of Undo: only the width let go is one step back.
		setColumnWidth(this.view, d.pos, w, { history: false });
	}

	onEnd() {
		const d = this.drag;
		this.drag = null;
		for (const el of [this.target, window]) {
			if (!el) continue;
			el.removeEventListener("touchmove", this.onMove);
			el.removeEventListener("touchend", this.onEnd);
			el.removeEventListener("touchcancel", this.onEnd);
		}
		this.target = null;
		this.view.dom.classList.remove("pm-col-sizing");
		if (!d) return;
		if (d.w !== d.w0) {
			// Back to where it began without a step, then the final width as one Undo step.
			setColumnWidth(this.view, d.pos, Math.round(d.w0), { history: false });
			setColumnWidth(this.view, d.pos, d.w);
		}
		this.view.dispatch(this.view.state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
	}

	destroy() {
		this.onEnd();
		this.view.dom.removeEventListener("touchstart", this.onStart, { capture: true });
	}
}

/** Column sizing by touch; `minWidth` as columnResizing's cellMinWidth. */
export function tableTouchResizePlugin({ minWidth = 60 } = {}) {
	return new Plugin({ view: (view) => new TouchResize(view, minWidth) });
}
