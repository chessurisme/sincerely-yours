// Dragging with a mouse from a table cell (models/table-drag.js: dragPick):
// within the cell it picks words, straight down or up into another cell it picks
// that whole column, and down and sideways into another column the whole table.
// prosemirror-tables picks a box of cells on the same drag; this plugin comes
// after tableEditing, so its listener runs after that one's and has the last word.
// Shift+click still picks a box of cells. A finger uses table-touch-select.js.
import { Plugin } from "prosemirror-state";
import { CellSelection, TableMap } from "prosemirror-tables";
import { dragPick } from "../../models/table-drag.js";

/** The cell (resolved just before it) whose element holds `target`, or null. */
function cellOf(view, target) {
	const el = target instanceof Element ? target.closest("td, th") : null;
	if (!el || !view.dom.contains(el) || el.closest("tfoot")) return null;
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

/** Where the cell sits in its table's grid: { tableStart, map, rect }. */
function placeOf($cell) {
	const tableStart = $cell.start(-1);
	const map = TableMap.get($cell.node(-1));
	return { tableStart, map, rect: map.findCell($cell.pos - tableStart) };
}

function startDrag(view, start) {
	const $anchor = cellOf(view, start.target);
	if (!$anchor) return;
	const anchorPos = $anchor.pos;
	const move = (e) => {
		if (!(e.buttons & 1)) return stop();
		const $head = cellOf(view, document.elementFromPoint(e.clientX, e.clientY));
		const { doc } = view.state;
		if (!$head || anchorPos > doc.content.size) return;
		const $a = doc.resolve(anchorPos);
		if ($a.nodeAfter == null || $a.start(-1) !== $head.start(-1)) return;
		const a = placeOf($a);
		const h = placeOf($head);
		const pick = dragPick(a.rect, h.rect, $head.pos === anchorPos);
		if (pick === "words") return;
		let sel;
		if (pick === "column") sel = CellSelection.colSelection($a, $head);
		else {
			const { map, tableStart } = a;
			sel = new CellSelection(doc.resolve(tableStart + map.map[0]), doc.resolve(tableStart + map.map[map.map.length - 1]));
		}
		if (!view.state.selection.eq(sel)) view.dispatch(view.state.tr.setSelection(sel));
	};
	const stop = () => {
		view.root.removeEventListener("mousemove", move);
		view.root.removeEventListener("mouseup", stop);
		view.root.removeEventListener("dragstart", stop);
	};
	view.root.addEventListener("mousemove", move);
	view.root.addEventListener("mouseup", stop);
	view.root.addEventListener("dragstart", stop);
}

export function tableDragSelectPlugin() {
	return new Plugin({
		props: {
			handleDOMEvents: {
				mousedown(view, e) {
					if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && view.editable) startDrag(view, e);
					return false;
				},
			},
		},
	});
}
