// How wide a table's columns are: as drawn, as kept (a cell's `colwidth`, the
// `.w-C-180` mark), and as wide as their words. A table is as wide as its columns
// add up to, so sizing one must leave the others as they are: docs/wiki/smart-tables.md.
import { Plugin } from "prosemirror-state";
import { cellAround, columnResizingPluginKey, TableMap } from "prosemirror-tables";
import { tableAt } from "./smart-table-cells.js";

/** The narrowest a column can be made, by hand or by fitting it: a checkbox or a two-digit number, and its padding. */
export const COLUMN_MIN = 36;
// A double click on a column of long paragraphs stops here, where lines still read well.
const FIT_MAX = 560;

/** Which column has its right edge at the cell at `pos`: { tablePos, col }. */
export function lineOf(doc, pos) {
	const $cell = doc.resolve(pos);
	const map = TableMap.get($cell.node(-1));
	const tableStart = $cell.start(-1);
	return { tablePos: tableStart - 1, col: map.findCell($cell.pos - tableStart).right - 1 };
}

/** Each column's width on screen, in px. */
export function drawnWidths(view, tablePos) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return [];
	const { map, tableStart } = t;
	const out = Array(map.width).fill(0);
	const cells = [...new Set(map.map)].map((pos) => ({ pos, rect: map.findCell(pos) }));
	// Cells one column wide first; a merged one only shares its width out where there is none.
	cells.sort((a, b) => a.rect.right - a.rect.left - (b.rect.right - b.rect.left));
	for (const { pos, rect } of cells) {
		const dom = out.slice(rect.left, rect.right).every(Boolean) ? null : view.nodeDOM(tableStart + pos);
		if (!(dom instanceof HTMLElement)) continue;
		const share = dom.getBoundingClientRect().width / (rect.right - rect.left);
		for (let c = rect.left; c < rect.right; c++) out[c] ||= Math.round(share);
	}
	return out;
}

/** The width each column keeps (0: none, it is as wide as its words). */
export function keptWidths({ table, map }) {
	const out = Array(map.width).fill(0);
	for (const pos of new Set(map.map)) {
		const { left } = map.findCell(pos);
		(table.nodeAt(pos).attrs.colwidth || []).forEach((w, i) => (out[left + i] ||= w || 0));
	}
	return out;
}

/** Gives the table's columns these widths ({ [column]: px }), on every cell in them. */
export function setWidths(tr, tablePos, widths) {
	const t = tableAt(tr.doc, tablePos);
	if (!t) return tr;
	for (const pos of new Set(t.map.map)) {
		const { left, right } = t.map.findCell(pos);
		const { attrs } = t.table.nodeAt(pos);
		const colwidth = attrs.colwidth ? attrs.colwidth.slice() : Array(right - left).fill(0);
		let changed = false;
		for (let c = left; c < right; c++) {
			if (!widths[c] || colwidth[c - left] === widths[c]) continue;
			colwidth[c - left] = widths[c];
			changed = true;
		}
		if (changed) tr.setNodeMarkup(t.tableStart + pos, null, { ...attrs, colwidth });
	}
	return tr;
}

/** Keeps every column that has no width yet at the width it is drawn at; not a step of its own in Undo. */
export function holdWidths(view, tablePos) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return;
	const kept = keptWidths(t);
	if (kept.every(Boolean)) return;
	const drawn = drawnWidths(view, tablePos);
	const tr = setWidths(view.state.tr, tablePos, kept.map((w, c) => (w ? 0 : drawn[c])));
	if (tr.docChanged) view.dispatch(tr.setMeta("addToHistory", false));
}

/** How wide column `col` is with each cell's words on one line. */
function wordsWidth(view, tablePos, col) {
	const holder = view.nodeDOM(tablePos);
	const table = holder instanceof Element ? holder.querySelector("table") : null;
	const t = tableAt(view.state.doc, tablePos);
	if (!table || !t) return 0;
	const copy = document.createElement("table");
	copy.className = table.className;
	const add = (cell) => {
		if (!cell) return;
		const twin = cell.cloneNode(true);
		twin.removeAttribute("colspan");
		twin.removeAttribute("rowspan");
		copy.insertRow().append(twin);
	};
	const { map, tableStart } = t;
	for (let r = 0; r < map.height; r++) {
		const pos = map.map[r * map.width + col];
		const rect = map.findCell(pos);
		// A cell merged over more columns says nothing about this one.
		if (rect.top === r && rect.right - rect.left === 1) add(view.nodeDOM(tableStart + pos));
	}
	add(table.tFoot?.rows[0]?.cells[col]);
	for (const el of copy.querySelectorAll(".column-resize-handle")) el.remove();
	// Measured in a copy beside the editor, with the note's own styles, so the note never moves.
	const box = document.createElement("div");
	box.className = `${view.dom.className} pm-fit-measure`;
	box.setAttribute("aria-hidden", "true");
	box.inert = true;
	box.append(copy);
	view.dom.parentElement.append(box);
	const width = copy.getBoundingClientRect().width;
	box.remove();
	return Math.ceil(width);
}

/** Makes a column just wide enough for its words. One step in Undo. */
export function fitColumn(view, tablePos, col) {
	const words = wordsWidth(view, tablePos, col);
	if (!words) return;
	holdWidths(view, tablePos);
	const tr = setWidths(view.state.tr, tablePos, { [col]: Math.min(FIT_MAX, Math.max(COLUMN_MIN, words)) });
	if (tr.docChanged) view.dispatch(tr);
}

/**
 * Beside prosemirror-tables' columnResizing, and before it: the other columns
 * hold still from the first move of a drag, and a double click on a line fits
 * the column to its words.
 */
export function tableWidthsPlugin() {
	const line = (view) => {
		const at = columnResizingPluginKey.getState(view.state)?.activeHandle ?? -1;
		return at > -1 && cellAround(view.state.doc.resolve(at + 1)) ? lineOf(view.state.doc, at) : null;
	};
	return new Plugin({
		props: {
			handleDOMEvents: {
				mousedown(view, e) {
					const at = view.editable && e.button === 0 && line(view);
					if (!at) return false;
					const stop = () => {
						window.removeEventListener("mousemove", hold);
						window.removeEventListener("mouseup", stop);
					};
					const hold = () => {
						stop();
						if (!view.isDestroyed) holdWidths(view, at.tablePos);
					};
					window.addEventListener("mousemove", hold);
					window.addEventListener("mouseup", stop);
					return false;
				},
				dblclick(view, e) {
					const at = view.editable && line(view);
					if (!at) return false;
					e.preventDefault();
					fitColumn(view, at.tablePos, at.col);
					view.focus();
					return true;
				},
			},
		},
	});
}
