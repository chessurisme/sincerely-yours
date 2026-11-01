// Picking several table cells on a phone, the way a mouse drag does on a
// computer: press and hold on a cell until it's picked, then slide the finger
// over the others. Letting go keeps them picked, ready for the table menu
// (table-controls.js), which opens on its own when the finger lifts: color,
// merge, clear, delete.
//
// A short press still places the cursor, and a quick swipe still scrolls.
import { Plugin } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";

const HOLD_MS = 380; // how long a press must stay put to start picking cells
const SLOP = 10; // px a finger may wander while holding

/** The cell (resolved just before it) at a point on screen, or null. */
function cellAt(view, x, y) {
	const el = document.elementFromPoint(x, y)?.closest("td, th");
	if (!el || !view.dom.contains(el)) return null;
	let pos;
	try {
		pos = view.posAtDOM(el, 0);
	} catch (_) {
		return null;
	}
	const $pos = view.state.doc.resolve(pos);
	for (let d = $pos.depth; d > 0; d--) {
		const role = $pos.node(d).type.spec.tableRole;
		if (role === "cell" || role === "header_cell") return view.state.doc.resolve($pos.before(d));
	}
	return null;
}

// The table a resolved cell is in: its start, so two cells can be compared.
const tableOf = ($cell) => $cell.start(-1);

class TouchCellSelect {
	constructor(view) {
		this.view = view;
		this.timer = 0;
		this.start = null; // { x, y } of the press
		this.anchor = null; // the cell held, once picking has started
		this.picking = false;
		this.onStart = this.onStart.bind(this);
		this.onMove = this.onMove.bind(this);
		this.onEnd = this.onEnd.bind(this);
		this.onMenu = this.onMenu.bind(this);
		view.dom.addEventListener("touchstart", this.onStart, { passive: true });
		// Not passive: while picking, the finger mustn't scroll the page.
		document.addEventListener("touchmove", this.onMove, { passive: false });
		document.addEventListener("touchend", this.onEnd);
		document.addEventListener("touchcancel", this.onEnd);
		view.dom.addEventListener("contextmenu", this.onMenu);
	}

	onStart(e) {
		this.reset();
		if (e.touches.length !== 1 || !this.view.editable) return;
		const t = e.touches[0];
		const $cell = cellAt(this.view, t.clientX, t.clientY);
		if (!$cell) return;
		this.start = { x: t.clientX, y: t.clientY };
		this.timer = setTimeout(() => this.begin($cell), HOLD_MS);
	}

	begin($cell) {
		this.timer = 0;
		const { view } = this;
		if (view.isDestroyed) return;
		this.anchor = $cell;
		this.picking = true;
		// No word selection or magnifier of the phone's own while cells are picked.
		view.dom.classList.add("pm-picking-cells");
		window.getSelection()?.removeAllRanges();
		this.select($cell);
		navigator.vibrate?.(8);
	}

	select($head) {
		const { view } = this;
		const sel = new CellSelection(this.anchor, $head);
		if (view.state.selection.eq(sel)) return;
		view.dispatch(view.state.tr.setSelection(sel));
	}

	onMove(e) {
		const t = e.touches[0];
		if (!t) return;
		if (this.timer && this.start && Math.hypot(t.clientX - this.start.x, t.clientY - this.start.y) > SLOP) {
			// A swipe, not a hold: let it scroll.
			this.reset();
			return;
		}
		if (!this.picking) return;
		e.preventDefault();
		const $head = cellAt(this.view, t.clientX, t.clientY);
		if (!$head || tableOf($head) !== tableOf(this.anchor)) return;
		// The document may have changed under the finger; read the anchor afresh.
		this.anchor = this.view.state.doc.resolve(Math.min(this.anchor.pos, this.view.state.doc.content.size));
		this.select($head);
	}

	onEnd(e) {
		const was = this.picking;
		this.reset();
		// The lift that ends a pick isn't a tap that moves the cursor.
		if (was && e.cancelable) e.preventDefault();
		// What can be done with them, right away: merge, color, clear, delete.
		if (was) setTimeout(() => !this.view.isDestroyed && this.view.dom.tableControls?.openCellMenu(), 0);
	}

	onMenu(e) {
		if (this.picking || this.timer) e.preventDefault();
	}

	reset() {
		clearTimeout(this.timer);
		this.timer = 0;
		this.start = null;
		this.picking = false;
		this.view.dom.classList.remove("pm-picking-cells");
	}

	destroy() {
		this.reset();
		this.view.dom.removeEventListener("touchstart", this.onStart);
		document.removeEventListener("touchmove", this.onMove);
		document.removeEventListener("touchend", this.onEnd);
		document.removeEventListener("touchcancel", this.onEnd);
		this.view.dom.removeEventListener("contextmenu", this.onMenu);
	}
}

export function tableTouchSelectPlugin() {
	return new Plugin({ view: (view) => new TouchCellSelect(view) });
}
