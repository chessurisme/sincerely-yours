// Copying cells and pasting them into another table (or the same one) with nothing
// lost: colors, bold, links, merges, and in a smart table each column's type and
// options. What fits where: docs/wiki/smart-tables.md.
import { DOMSerializer, Fragment, Slice } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { __clipCells as repeatCells, __insertCells as insertCells, __pastedCells as pastedCells, CellSelection, isInTable, selectedRect, TableMap } from "prosemirror-tables";
import { parseMarkdown, schema, tableHeaders } from "../../models/markdown-schema.js";
import { cleanColumn } from "../../models/smart-table.js";
import { movedText, pastedOptions, readTabbed, shownText, writeTabbed } from "../../models/table-paste.js";
import { cellRef, columnsOf, columnTexts, nodes, tableAt } from "./smart-table-cells.js";
import { CELL_MIN } from "./smart-table-view.js";
import { keptWidths, setWidths } from "./table-widths.js";

const INFO = "data-sy-cells"; // on the copied HTML: the columns the cells came from

const paragraph = (text) => nodes.paragraph.create(null, text ? schema.text(text) : null);

// ── Copying ───────────────────────────────────────────────────────────────

/** What cells picked in a smart table leave behind unless it is noted: their columns' setup and names. */
function copiedInfo(state) {
	if (!(state.selection instanceof CellSelection)) return null;
	const rect = selectedRect(state);
	if (!rect.table.attrs.smart) return null;
	const cols = columnsOf(rect).slice(rect.left, rect.right);
	const names = cols.map((_, i) => cellRef(rect, 0, rect.left + i).node.textContent);
	return { cols, names, head: rect.top === 0, icons: rect.table.attrs.icons };
}

/** The picked cells as rows of the words they show, for apps that take only words. */
function copiedText(state) {
	if (!(state.selection instanceof CellSelection)) return "";
	const rect = selectedRect(state);
	const cols = rect.table.attrs.smart ? columnsOf(rect) : [];
	const rows = [];
	for (let r = rect.top; r < rect.bottom; r++) {
		const row = [];
		for (let c = rect.left; c < rect.right; c++) {
			const { pos, node } = cellRef(rect, r, c);
			const at = rect.map.findCell(pos - rect.tableStart);
			const words = at.top === r && at.left === c ? node.textBetween(0, node.content.size, "\n", "\n") : "";
			row.push(r > 0 && cols[c] ? shownText(cols[c], words) : words);
		}
		rows.push(row);
	}
	return rows.length === 1 && rows[0].length === 1 ? rows[0][0] : writeTabbed(rows);
}

// The note's own HTML, plus what only a smart table has (read back in models/markdown-schema.js).
function copySerializer(info) {
	const dom = DOMSerializer.nodesFromSchema(schema);
	const tableDOM = dom.table;
	const headDOM = dom.table_header;
	dom.table = (node) => {
		const [tag, attrs, ...rest] = tableDOM(node);
		return [tag, node.attrs.smart ? { ...attrs, "data-sy-smart": node.attrs.icons ? "icons" : "plain" } : attrs, ...rest];
	};
	dom.table_header = (node) => {
		const [tag, attrs, ...rest] = headDOM(node);
		return [tag, node.attrs.col ? { ...attrs, "data-sy-col": JSON.stringify(node.attrs.col) } : attrs, ...rest];
	};
	const serializer = new DOMSerializer(dom, DOMSerializer.marksFromSchema(schema));
	const write = serializer.serializeFragment.bind(serializer);
	serializer.serializeFragment = (fragment, options, target) => {
		const out = write(fragment, options, target);
		if (info() && out.firstElementChild) out.firstElementChild.setAttribute(INFO, JSON.stringify(info()));
		return out;
	};
	return serializer;
}

// ── Pasting ───────────────────────────────────────────────────────────────

function readInfo(html) {
	if (!html?.includes(INFO)) return null;
	try {
		const data = JSON.parse(new DOMParser().parseFromString(html, "text/html").querySelector(`[${INFO}]`).getAttribute(INFO));
		return { cols: data.cols.map(cleanColumn), names: data.names.map(String), head: !!data.head, icons: data.icons !== false };
	} catch (_) {
		return null;
	}
}

/** Pasted cells as a table: { table, map, cols, names, head, icons }, `cols` null when they came from a plain one. */
function readCells(slice, data) {
	const html = data?.getData("text/html");
	let cells = pastedCells(slice);
	if (!cells && !html) {
		const text = data?.getData("text/plain") || "";
		const tabbed = readTabbed(text);
		if (tabbed) cells = pastedCells(new Slice(Fragment.from(tabbed.map((row) => nodes.table_row.create(null, row.map((t) => nodes.table_cell.create(null, t.split("\n").map(paragraph)))))), 0, 0));
		else if (/^\s*\|.*\|/.test(text)) {
			const doc = parseMarkdown(text.replace(/\r\n?/g, "\n"));
			if (doc.childCount === 1 && doc.firstChild.type === nodes.table) slice = new Slice(doc.content, 0, 0);
			cells = pastedCells(slice);
		}
	}
	if (!cells || !cells.width) return null;
	const table = nodes.table.create(
		null,
		cells.rows.map((row) => nodes.table_row.create(null, row)),
	);
	const map = TableMap.get(table);
	const info = readInfo(html);
	if (info && info.cols.length === map.width) return { table, map, ...info };
	// A whole smart table carries its setup on its header cells.
	const t = { table, map, tableStart: 0 };
	const first = Array.from({ length: map.width }, (_, c) => cellRef(t, 0, c).node);
	const smart = first.every((cell) => cell.attrs.col);
	return { table, map, cols: smart ? columnsOf(t) : null, names: first.map((cell) => cell.textContent), head: smart || first.every((cell) => cell.type === nodes.table_header), icons: true };
}

const sameWords = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pastes `from` (readCells) in the table around the cursor or the picked cells. */
function pasteInTable(state, from) {
	const rect = selectedRect(state);
	const tablePos = rect.tableStart - 1;
	const smart = rect.table.attrs.smart;
	const { headerRow, headerCol } = tableHeaders(rect.table);
	const old = smart ? columnsOf(rect) : [];
	const widths = keptWidths(rect);
	const { top, left } = rect;
	const h = rect.bottom - top;
	const w = rect.right - left;
	// The same headers twice would be a row of names among the rows: left out.
	const again = from.head && top > 0 && from.map.height > 1 && headerRow && from.names.every((name, c) => left + c < rect.map.width && sameWords(name, cellRef(rect, 0, left + c).node.textContent));
	const skip = again ? 1 : 0;
	const source = { table: from.table, map: from.map, tableStart: 0 };
	const height = from.map.height - skip;
	// Each column's setup where it lands: the one there, or for a new column the one it came with.
	const cols = Array.from({ length: from.map.width }, (_, c) => (smart ? old[left + c] || from.cols?.[c] || cleanColumn({}) : null));
	const texts = cols.map(() => []);
	const rows = [];
	for (let r = 0; r < height; r++) {
		const row = [];
		for (let c = 0; c < from.map.width; c++) {
			const { pos, node } = cellRef(source, r + skip, c);
			const at = from.map.findCell(pos);
			const starts = at.top === r + skip && at.left === c;
			const down = top + r;
			const across = left + c;
			const heading = (headerRow && down === 0) || (headerCol && across === 0);
			const type = heading ? nodes.table_header : nodes.table_cell;
			const size = { colwidth: null, col: smart && down === 0 ? cols[c] : null };
			if (!starts) {
				// A smart table has one cell in each spot, so a merged one is taken apart.
				if (smart) row.push(type.createAndFill(size));
				continue;
			}
			const named = from.head && r + skip === 0;
			const words = node.textContent;
			// A header's words are a name, not a value of its column.
			const moved = named || down === 0 ? null : movedText(words, from.cols?.[c], cols[c]);
			if (!named && down > 0) texts[c].push(moved ?? words);
			const attrs = { ...node.attrs, ...size, ...(smart ? { colspan: 1, rowspan: 1 } : {}) };
			row.push(type.create(attrs, moved == null ? node.content : paragraph(moved)));
		}
		rows.push(Fragment.from(row));
	}
	let cells = { width: from.map.width, height, rows };
	// Picked cells that hold the copy a whole number of times are filled with it; else it goes in once, all of it.
	if (state.selection instanceof CellSelection && h % height === 0 && w % cells.width === 0) cells = repeatCells(cells, w, h);
	let tr;
	insertCells(state, (made) => (tr = made), rect.tableStart, rect, cells);

	const now = tableAt(tr.doc, tablePos);
	const isNew = (c) => c >= rect.map.width;
	if (smart) {
		for (let c = 0; c < now.map.width; c++) {
			const i = c - left;
			if (i < 0 || i >= cells.width) continue;
			const src = i % from.map.width;
			let col = isNew(c) ? cols[src] : old[c];
			if (["select", "multi"].includes(col.type)) col = { ...col, options: pastedOptions(col, isNew(c) ? columnTexts(now, c) : texts[src], from.cols?.[src]) };
			const at = cellRef(tableAt(tr.doc, tablePos), 0, c);
			tr.setNodeMarkup(at.pos, null, { ...at.node.attrs, col: cleanColumn(col) });
		}
	}
	// A new column is named as it was where it came from.
	if (from.head || from.cols) {
		for (let c = Math.max(rect.map.width, left); c < Math.min(now.map.width, left + from.map.width); c++) {
			if (!headerRow || top === 0) break;
			const at = cellRef(tableAt(tr.doc, tablePos), 0, c);
			const name = from.names[c - left];
			if (name && !at.node.textContent) tr.replaceWith(at.pos + 1, at.pos + at.node.nodeSize - 1, paragraph(name));
		}
	}
	// The table keeps its columns' widths; a new column keeps the one it came with.
	const came = keptWidths(source);
	const sized = widths.every(Boolean);
	setWidths(tr, tablePos, Array.from({ length: now.map.width }, (_, c) => (isNew(c) ? came[c - left] || (sized ? CELL_MIN : 0) : widths[c])));
	return tr;
}

/** Some of a smart table's cells pasted outside a table: a smart table of their own, its columns named. */
function smartTableOf({ table, map, cols, names, head, icons }) {
	const rows = [];
	const cell = (type, node, col = null) => type.create({ ...node.attrs, col }, node.content);
	if (!head) rows.push(nodes.table_row.create(null, cols.map((col, c) => nodes.table_header.create({ col, colwidth: table.nodeAt(map.map[c])?.attrs.colwidth }, paragraph(names[c])))));
	table.forEach((row, _o, r) => {
		const line = [];
		row.forEach((node, offset) => {
			const isHead = head && r === 0;
			line.push(isHead ? cell(nodes.table_header, node, cols[map.findCell(rowStart(table, r) + 1 + offset).left]) : cell(node.type, node));
		});
		rows.push(nodes.table_row.create(null, line));
	});
	return nodes.table.create({ smart: true, icons }, rows);
}

function rowStart(table, r) {
	let at = 0;
	for (let i = 0; i < r; i++) at += table.child(i).nodeSize;
	return at;
}

export function tableClipboardPlugin() {
	let info = null;
	const serializer = copySerializer(() => info);
	return new Plugin({
		props: {
			clipboardSerializer: serializer,
			// Called first of the copy's steps, so it is where the picked cells are noted.
			transformCopied(slice, view) {
				info = copiedInfo(view.state);
				return slice;
			},
			clipboardTextSerializer: (_slice, view) => copiedText(view.state),
			handlePaste(view, event, slice) {
				const { state } = view;
				if (state.selection.$from.parent.type.spec.code) return false;
				const inTable = isInTable(state);
				const html = event.clipboardData?.getData("text/html");
				if (!inTable && !html?.includes(INFO)) return false;
				const from = readCells(slice, event.clipboardData);
				if (!from) return false;
				if (inTable) {
					view.dispatch(pasteInTable(state, from).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
					return true;
				}
				if (!from.cols) return false;
				const { $from } = state.selection;
				const table = smartTableOf(from);
				const blank = $from.depth === 1 && $from.parent.type === nodes.paragraph && !$from.parent.content.size && state.selection.empty;
				const tr = blank ? state.tr.replaceWith($from.before(), $from.after(), table) : state.tr.replaceSelection(new Slice(Fragment.from(table), 0, 0));
				view.dispatch(tr.scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
				return true;
			},
		},
	});
}
