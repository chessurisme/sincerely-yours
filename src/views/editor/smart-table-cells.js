// Reading a smart table, and changing its cells, columns and rows.
import { CellSelection, TableMap } from "prosemirror-tables";
import { schema, tableHeaders } from "../../models/markdown-schema.js";
import { calcsFor, cleanColumn, compareCells, convertText, guessType, optionsFrom } from "../../models/smart-table.js";
import { showSheet, toast } from "../components/sheet.js";

export const { nodes } = schema;

export function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

// ── Reading a table ───────────────────────────────────────────────────────

/** The table at `tablePos`: { table, tableStart, map }, or null. */
export function tableAt(doc, tablePos) {
	const table = tablePos != null && tablePos >= 0 && tablePos < doc.content.size ? doc.nodeAt(tablePos) : null;
	return table && table.type === nodes.table ? { table, tableStart: tablePos + 1, map: TableMap.get(table) } : null;
}

/** Each column's setup, from its header cell. */
export function columnsOf({ table, map }) {
	return Array.from({ length: map.width }, (_, c) => cleanColumn(table.nodeAt(map.map[c])?.attrs.col));
}

/** The cell at grid row r, column c: { pos (in the doc), node }. */
export function cellRef(t, r, c) {
	const pos = t.map.map[r * t.map.width + c];
	return { pos: t.tableStart + pos, node: t.table.nodeAt(pos) };
}

/**
 * Whether grid spot (r, c) is where its cell starts. A merged cell (in a smart
 * table turned smart anyway) counts once, under its top-left spot: its
 * leftmost column says its type, and Calculate counts it there.
 */
function startsAt(t, r, c) {
	const rect = t.map.findCell(t.map.map[r * t.map.width + c]);
	return rect.top === r && rect.left === c;
}

/** A file cell's pieces: its pictures and its linked names. */
export function filesOf(cell) {
	const out = [];
	cell.descendants((node) => {
		if (node.type === nodes.image) out.push({ image: true, src: node.attrs.src, name: node.attrs.alt || "" });
		else if (node.isText) {
			const link = node.marks.find((m) => m.type === schema.marks.link);
			if (link) out.push({ name: node.text, href: link.attrs.href });
		}
	});
	return out;
}

/** Whether any cell spans more than one spot (a smart table can't have merged cells). */
function hasMerges(table) {
	let merged = false;
	table.descendants((node) => {
		if (node.type.spec.tableRole === "cell" || node.type.spec.tableRole === "header_cell") {
			if (node.attrs.colspan > 1 || node.attrs.rowspan > 1) merged = true;
			return false;
		}
		return true;
	});
	return merged;
}

/** The smart table cell holding position `pos`: { tablePos, r, c, col }, or null. */
export function smartCellAt(doc, pos) {
	const $pos = doc.resolve(pos);
	for (let d = $pos.depth; d > 0; d--) {
		const role = $pos.node(d).type.spec.tableRole;
		if (role !== "cell" && role !== "header_cell") continue;
		const tablePos = $pos.before(d - 2); // cell, then row, then table
		const t = tableAt(doc, tablePos);
		if (!t || !t.table.attrs.smart) return null;
		const rect = t.map.findCell($pos.before(d) - t.tableStart);
		if (rect.top === 0) return null;
		return { tablePos, r: rect.top, c: rect.left, col: columnsOf(t)[rect.left] };
	}
	return null;
}

// ── Changing a table ──────────────────────────────────────────────────────

/** A cell's content holding `text` (or the given inline nodes). */
function cellContent(text, inline) {
	const kids = inline || (text ? [schema.text(text)] : []);
	return nodes.paragraph.create(null, kids);
}

/**
 * The selection for a picked cell (select, date, checkbox, file): the cell
 * itself, never a cursor in its words. Those are hidden behind the chips, and
 * a cursor the browser can't show there left the editor's selection behind:
 * a click elsewhere didn't move it, and the next keys went to the cell.
 */
export const cellPicked = (doc, cellPos) => CellSelection.create(doc, cellPos);

/** Puts new words (or inline nodes) in cell (r, c) of the table at tablePos. */
export function setCell(view, { tablePos, r, c }, text, inline) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return;
	const { pos, node } = cellRef(t, r, c);
	const tr = view.state.tr.replaceWith(pos + 1, pos + node.nodeSize - 1, cellContent(text, inline));
	tr.setSelection(cellPicked(tr.doc, pos));
	view.dispatch(tr);
}

/**
 * Changes column c's setup; `texts(old)` may give new words for its body
 * cells (a type change keeps what it can of them).
 */
export function setColumn(view, tablePos, c, col, texts) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return;
	const tr = view.state.tr;
	if (texts) {
		// Bottom row first, so positions above stay put.
		for (let r = t.map.height - 1; r >= 1; r--) {
			if (!startsAt(t, r, c)) continue;
			const { pos, node } = cellRef(t, r, c);
			const text = texts(node.textContent, node);
			if (text == null || text === node.textContent) continue;
			tr.replaceWith(pos + 1, pos + node.nodeSize - 1, cellContent(text));
		}
	}
	const head = cellRef(t, 0, c);
	tr.setNodeMarkup(tr.mapping.map(head.pos), null, { ...head.node.attrs, col: cleanColumn(col) });
	view.dispatch(tr);
}

/** Column c's body cells' words. */
export function columnTexts(t, c) {
	const out = [];
	for (let r = 1; r < t.map.height; r++) if (startsAt(t, r, c)) out.push(cellRef(t, r, c).node.textContent);
	return out;
}

/** Makes column c a column of `type`, keeping what it can of its cells. */
export function setType(view, tablePos, c, type) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return;
	const old = columnsOf(t)[c];
	if (old.type === type) return;
	const col = { type, calc: calcsFor(type).some((k) => k.id === old.calc) ? old.calc : undefined };
	const texts = columnTexts(t, c).map((x) => convertText(x, old.type, type));
	if (type === "select" || type === "multi") col.options = optionsFrom(texts, type === "multi", old.options || []);
	setColumn(view, tablePos, c, col, (text) => (old.type === "file" && type !== "file" ? text : convertText(text, old.type, type)));
}

/** Turns the table at tablePos into a smart table, or back into a plain one. */
export function toggleSmart(view, tablePos, { force = false } = {}) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return false;
	const { table, tableStart, map } = t;
	const tr = view.state.tr;
	if (table.attrs.smart) {
		for (let c = 0; c < map.width; c++) {
			const head = cellRef(t, 0, c);
			tr.setNodeMarkup(head.pos, null, { ...head.node.attrs, col: null });
		}
		tr.setNodeMarkup(tablePos, null, { ...table.attrs, smart: false });
		view.dispatch(tr);
		return true;
	}
	if (hasMerges(table) && !force) {
		showSheet({
			title: "This table has merged cells",
			text: "A smart table works best with one cell in each spot. If you go on: a merged cell takes the type of its leftmost column and counts once in Calculate; columns under one merged header share one type; and the rows can't be sorted while a cell spans two rows. Nothing is unmerged or lost.",
			actions: [
				{ label: "Turn smart anyway", style: "dark", onClick: () => toggleSmart(view, tablePos, { force: true }) },
				{ label: "Cancel", style: "white" },
			],
		});
		return false;
	}
	// A smart table names its columns in a header row: the first row becomes one.
	const headed = tableHeaders(table).headerRow;
	for (let c = 0; c < map.width; c++) {
		// A header cell merged across columns is set once, by its leftmost column.
		if (map.findCell(map.map[c]).left !== c) continue;
		const { pos, node } = cellRef(t, 0, c);
		const type = c === 0 ? "text" : guessType(columnTexts(t, c));
		const attrs = { ...node.attrs, align: null, col: cleanColumn({ type }) };
		tr.setNodeMarkup(pos, headed ? null : nodes.table_header, attrs);
	}
	// Each column's type sets its alignment now, not the plain table's.
	table.descendants((node, pos) => {
		if (node.type.spec.tableRole === "cell" && node.attrs.align) tr.setNodeMarkup(tableStart + pos, null, { ...node.attrs, align: null });
		return node.type.spec.tableRole === "row";
	});
	tr.setNodeMarkup(tablePos, null, { ...table.attrs, smart: true });
	view.dispatch(tr);
	return true;
}

/** Sorts the table's rows (under its header row) by column c, `dir` 1 up or -1 down. */
export function sortRows(view, tablePos, c, dir) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return false;
	const { table } = t;
	let spans = false;
	table.descendants((node) => {
		if (node.attrs.rowspan > 1) spans = true;
		return !spans;
	});
	if (spans) {
		toast("Unmerge the cells first to sort the rows");
		return false;
	}
	const col = table.attrs.smart ? columnsOf(t)[c] : { type: "text" };
	const head = tableHeaders(table).headerRow ? 1 : 0;
	const rows = [];
	for (let r = head; r < t.map.height; r++) rows.push({ row: table.child(r), text: cellRef(t, r, c).node.textContent, r });
	const sorted = rows.slice().sort((a, b) => compareCells(col, a.text, b.text, dir) || a.r - b.r);
	if (sorted.every((x, i) => x === rows[i])) return true;
	const all = [];
	for (let r = 0; r < head; r++) all.push(table.child(r));
	all.push(...sorted.map((x) => x.row));
	view.dispatch(view.state.tr.replaceWith(tablePos, tablePos + table.nodeSize, table.type.create(table.attrs, all)));
	return true;
}
