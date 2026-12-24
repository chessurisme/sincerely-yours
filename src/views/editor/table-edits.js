// Changes to a table's rows and columns: copy, move, insert, delete. No page parts:
// each takes the editor's state and hands back or sends a transaction.
import { Transform } from "prosemirror-transform";
import { addColumn, addRow, CellSelection, deleteColumn, deleteRow, deleteTable, isInTable, selectedRect } from "prosemirror-tables";
import { Fragment } from "prosemirror-model";
import { schema, tableHeaders } from "../../models/markdown-schema.js";
import { nextCellText } from "../../models/row-pattern.js";
import { compareCells } from "../../models/smart-table.js";
import { tableAt } from "./smart-table-cells.js";
import { CELL_MIN } from "./smart-table-view.js";
import { keptWidths, setWidths } from "./table-widths.js";

export const { nodes } = schema;

// ── The table under a position ────────────────────────────────────────────

/** The cell's rect ({ top, left, bottom, right } in grid spots) and node at grid spot (r, c). */
function cellAt({ table, map }, r, c) {
	const pos = map.map[r * map.width + c];
	return { pos, node: table.nodeAt(pos), rect: map.findCell(pos) };
}

// ── Commands ──────────────────────────────────────────────────────────────

/** A selection of the whole of row (or column) `index`. */
export function lineSelection(doc, tablePos, axis, index) {
	const { map, tableStart } = tableAt(doc, tablePos);
	const [a, b] = axis === "row" ? [index * map.width, index * map.width + map.width - 1] : [index, (map.height - 1) * map.width + index];
	const $a = doc.resolve(tableStart + map.map[a]);
	const $b = doc.resolve(tableStart + map.map[b]);
	return axis === "row" ? CellSelection.rowSelection($a, $b) : CellSelection.colSelection($a, $b);
}

/** Selects the cursor's cell when the cursor is in one, so cell commands cover it. */
export function selectCells(state) {
	if (state.selection instanceof CellSelection || !isInTable(state)) return state.tr;
	const { map, tableStart, top, left } = selectedRect(state);
	return state.tr.setSelection(new CellSelection(state.doc.resolve(tableStart + map.map[top * map.width + left])));
}

// A copied header row or column stops being a header: there's one of each.
function asCopy(cell, keepHeader) {
	return cell.type === nodes.table_header && !keepHeader ? nodes.table_cell.create(cell.attrs, cell.content) : cell;
}

/** Copies the selected rows (a row selection) in below them. */
export function duplicateRows(state, dispatch) {
	if (!(state.selection instanceof CellSelection) || !state.selection.isRowSelection()) return false;
	const { table, tableStart, top, bottom } = selectedRect(state);
	if (dispatch) {
		const { headerRow, headerCol } = tableHeaders(table);
		const copies = [];
		for (let r = top; r < bottom; r++) {
			const row = table.child(r);
			const cells = [];
			row.forEach((cell, _o, i) => cells.push(top === 0 && headerRow ? asCopy(cell, headerCol && i === 0) : cell));
			copies.push(row.type.create(row.attrs, cells));
		}
		let at = tableStart;
		for (let r = 0; r < bottom; r++) at += table.child(r).nodeSize;
		dispatch(state.tr.insert(at, copies).scrollIntoView());
	}
	return true;
}

/** Copies the selected columns (a column selection) in to their right. */
export function duplicateColumns(state, dispatch) {
	if (!(state.selection instanceof CellSelection) || !state.selection.isColSelection()) return false;
	const { table, tableStart, map, left, right } = selectedRect(state);
	if (dispatch) {
		const { headerRow, headerCol } = tableHeaders(table);
		const tr = state.tr;
		// Bottom row first, so the positions still to come stay put.
		let rowStart = tableStart + table.content.size;
		for (let r = table.childCount - 1; r >= 0; r--) {
			const row = table.child(r);
			rowStart -= row.nodeSize;
			const copies = [];
			let end = null;
			row.forEach((cell, offset) => {
				const rect = map.findCell(rowStart + 1 + offset - tableStart);
				if (rect.left < left || rect.right > right) return;
				copies.push(left === 0 && headerCol ? asCopy(cell, headerRow && r === 0) : cell);
				end = rowStart + 1 + offset + cell.nodeSize;
			});
			if (end != null) tr.insert(end, copies);
		}
		dispatch(tr.scrollIntoView());
	}
	return true;
}

/** Deletes the selected rows, or the whole table when they're all of it. */
export function deleteRows(state, dispatch) {
	return deleteRow(state, dispatch) || deleteTable(state, dispatch);
}

export function deleteColumns(state, dispatch) {
	return deleteColumn(state, dispatch) || deleteTable(state, dispatch);
}

/**
 * Why row (or column) `index` can't be moved to `gap` (the line before
 * row/column `gap`), or "" when it can. A merged cell has to stay whole.
 */
export function moveProblem(t, axis, index, gap) {
	const { map } = t;
	if (axis === "row" && t.table.attrs.smart && (index === 0 || gap === 0)) return "A smart table's header row stays on top";
	const along = axis === "row" ? map.width : map.height;
	for (let i = 0; i < along; i++) {
		const { rect } = axis === "row" ? cellAt(t, index, i) : cellAt(t, i, index);
		const [from, to] = axis === "row" ? [rect.top, rect.bottom] : [rect.left, rect.right];
		if (to - from > 1) return axis === "row" ? "Unmerge cells to move this row" : "Unmerge cells to move this column";
	}
	const count = axis === "row" ? map.height : map.width;
	if (gap > 0 && gap < count) {
		for (let i = 0; i < along; i++) {
			const { rect } = axis === "row" ? cellAt(t, gap, i) : cellAt(t, i, gap);
			if ((axis === "row" ? rect.top : rect.left) < gap) return "Can't drop inside merged cells";
		}
	}
	return "";
}

/** Moves row or column `index` to `gap`; null when it can't (see moveProblem). */
export function moveLine(state, tablePos, axis, index, gap) {
	const t = tableAt(state.doc, tablePos);
	if (!t || moveProblem(t, axis, index, gap)) return null;
	const { table, map } = t;
	const to = gap > index ? gap - 1 : gap;
	if (to === index) return null;
	const order = Array.from({ length: axis === "row" ? map.height : map.width }, (_, i) => i);
	order.splice(index, 1);
	order.splice(to, 0, index);
	const rank = new Map(order.map((line, i) => [line, i]));
	let moved;
	if (axis === "row") {
		const rows = [];
		table.forEach((row) => rows.push(row));
		moved = table.type.create(
			table.attrs,
			order.map((r) => rows[r]),
		);
	} else {
		const rows = [];
		table.forEach((row, rowOffset) => {
			const cells = [];
			row.forEach((cell, offset) => cells.push({ cell, left: map.findCell(rowOffset + 1 + offset).left }));
			cells.sort((a, b) => rank.get(a.left) - rank.get(b.left));
			rows.push(
				row.type.create(
					row.attrs,
					cells.map((c) => c.cell),
				),
			);
		});
		moved = table.type.create(table.attrs, rows);
	}
	const tr = state.tr.replaceWith(tablePos, tablePos + table.nodeSize, moved);
	return tr.setSelection(lineSelection(tr.doc, tablePos, axis, to));
}

/**
 * Adds a column at grid column `col`. Each of its cells takes the color of
 * the cell on its left in the same row (the one on its right when it's the
 * first column), so a colored row stays colored. In a table whose columns all
 * have a width it gets one too, or the whole table would let go of its size.
 */
function addColumnAt(tr, tablePos, col) {
	const t = tableAt(tr.doc, tablePos);
	if (!t) return null;
	const sized = keptWidths(t).every(Boolean);
	addColumn(tr, t, col);
	if (sized) setWidths(tr, tablePos, { [col]: CELL_MIN });
	const n = tableAt(tr.doc, tablePos);
	const from = col > 0 ? col - 1 : col + 1;
	if (!n || from >= n.map.width) return tr;
	for (let r = 0; r < n.map.height; r++) {
		const at = n.map.map[r * n.map.width + col];
		const src = n.map.map[r * n.map.width + from];
		const cell = n.table.nodeAt(at);
		// A merged cell that grew to cover the new spot keeps its own color.
		if (at === src || cell.attrs.colspan > 1) continue;
		const color = n.table.nodeAt(src).attrs.background || null;
		if ((cell.attrs.background || null) !== color) tr.setNodeMarkup(n.tableStart + at, null, { ...cell.attrs, background: color });
	}
	return tr;
}

/** Insert left (side -1) or right (1) of the selected columns, colors copied as addColumnAt says. */
export function insertColumn(side) {
	return (state, dispatch) => {
		if (!isInTable(state)) return false;
		const rect = selectedRect(state);
		const tr = addColumnAt(state.tr, rect.tableStart - 1, side < 0 ? rect.left : rect.right);
		if (tr && dispatch) dispatch(tr.scrollIntoView());
		return !!tr;
	};
}

/** A cell's words, and the marks on them, when it is one plain line; null for anything richer. */
function plainCell(cell) {
	if (cell.childCount !== 1 || cell.firstChild.type !== nodes.paragraph) return null;
	const p = cell.firstChild;
	let plain = true;
	p.forEach((child) => {
		if (!child.isText) plain = false;
	});
	return plain ? { text: p.textContent, marks: p.firstChild?.marks || [] } : null;
}

/**
 * A row just added at grid row `r` takes what the rows above it show: each cell
 * the color and alignment of the cell over it, and words that follow the
 * column's pattern (models/row-pattern.js: "Week 1", "Week 2" → "Week 3",
 * the same word kept, a date a week on), with that cell's bold or italic.
 * The header row is never part of a pattern.
 */
function fillNewRow(tr, tablePos, r) {
	const t = tableAt(tr.doc, tablePos);
	if (!t || r < 1 || r >= t.map.height) return tr;
	const { map, table, tableStart } = t;
	const w = map.width;
	const rows = [];
	for (let k = r - 1; k >= 1 && rows.length < 3; k--) rows.unshift(k);
	// Right to left, so a cell's new words never move the cells still to do.
	for (let col = w - 1; col >= 0; col--) {
		const at = map.map[r * w + col];
		// A cell from above reaching down, or one merged across from the left: not this row's own.
		if (at === map.map[(r - 1) * w + col] || (col > 0 && at === map.map[r * w + col - 1])) continue;
		const cell = table.nodeAt(at);
		const over = table.nodeAt(map.map[(r - 1) * w + col]);
		const attrs = { ...cell.attrs, background: over.attrs.background || null, align: over.attrs.align ?? cell.attrs.align ?? null };
		const above = rows.map((k) => plainCell(table.nodeAt(map.map[k * w + col])));
		const text = above.length && above.every(Boolean) ? nextCellText(above.map((x) => x.text)) : "";
		const content = text ? nodes.paragraph.create(null, schema.text(text, above.at(-1).marks)) : cell.content;
		tr.replaceWith(tableStart + at, tableStart + at + cell.nodeSize, cell.type.create(attrs, content));
	}
	return tr;
}

/** Insert below the selected rows: the new row follows the pattern of the rows above it (fillNewRow). */
export function insertRowBelow(state, dispatch) {
	if (!isInTable(state)) return false;
	if (dispatch) {
		const rect = selectedRect(state);
		const tr = state.tr;
		addRow(tr, rect, rect.bottom);
		fillNewRow(tr, rect.tableStart - 1, rect.bottom);
		dispatch(tr.scrollIntoView());
	}
	return true;
}

/** Adds `count` rows (or columns) past the table's end, as one change. */
export function addLinesAtEnd(state, tablePos, axis, count = 1) {
	if (!tableAt(state.doc, tablePos)) return null;
	const { tr } = state;
	for (let i = 0; i < count; i++) {
		const t = tableAt(tr.doc, tablePos);
		// A change of its own each time: prosemirror-tables' addColumn reads places through every step made so far.
		const one = new Transform(tr.doc);
		if (axis === "row") {
			addRow(one, t, t.map.height);
			fillNewRow(one, tablePos, t.map.height);
		} else addColumnAt(one, tablePos, t.map.width);
		for (const step of one.steps) tr.step(step);
	}
	return tr;
}

/**
 * Puts the columns in order of what row `r` says in each, `dir` 1 up or -1 down.
 * A header column stays first. Empty cells go last, as when rows are sorted.
 * Returns why it can't, or "".
 */
export function sortColumns(view, tablePos, r, dir) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return "";
	const { table, map } = t;
	if (new Set(map.map).size < map.map.length) return "Unmerge the cells first to sort the columns";
	const words = (c) => table.child(r).child(c).textContent;
	const held = tableHeaders(table).headerCol ? 1 : 0;
	const order = Array.from({ length: map.width - held }, (_, i) => i + held).sort((a, b) => compareCells({ type: "text" }, words(a), words(b), dir) || a - b);
	if (held) order.unshift(0);
	if (order.every((c, i) => c === i)) return "";
	const rows = [];
	table.forEach((row) => rows.push(row.copy(Fragment.from(order.map((c) => row.child(c))))));
	const tr = view.state.tr.replaceWith(tablePos, tablePos + table.nodeSize, table.copy(Fragment.from(rows)));
	view.dispatch(tr.setSelection(lineSelection(tr.doc, tablePos, "row", r)));
	return "";
}
