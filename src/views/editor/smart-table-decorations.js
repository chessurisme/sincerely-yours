// What a smart table draws over its words: types, icons and chips. Only what a
// change reached is drawn again.
import { TextSelection } from "prosemirror-state";
import { TableMap } from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../../models/markdown-schema.js";
import { changedRanges } from "./changed-blocks.js";
import { LINK_TYPES, PICKED_TYPES, readNumber } from "../../models/smart-table.js";
import { cellDisplay, typeIconEl } from "../smart-cells.js";
import { cellRef, columnsOf, el, filesOf, nodes, smartCellAt } from "./smart-table-cells.js";

/** The cell (doc position) the cursor is in, if it's a plain cursor. */
export function cursorCell(state) {
	const { $head } = state.selection;
	if (!state.selection.empty && !(state.selection instanceof TextSelection)) return -1;
	for (let d = $head.depth; d > 0; d--) {
		const role = $head.node(d).type.spec.tableRole;
		if (role === "cell" || role === "header_cell") return $head.before(d);
	}
	return -1;
}

// Each editor's pickers (the Notepad and the reader's notes can both be open).
export const hosts = new WeakMap();

/** Whether a typed cell shows something other than its words (cellDisplay would give an element). */
function showsSomething(col, text) {
	const t = text.trim();
	if (col.type === "number") return Number.isFinite(readNumber(t));
	return !!t && LINK_TYPES.includes(col.type);
}

/** One body cell's decorations: its type, and the chips over its words. */
function cellDecos(t, r, c, cols, cursor, decos) {
	const { pos, node: cell } = cellRef(t, r, c);
	const rect = t.map.findCell(pos - t.tableStart);
	if (rect.top !== r || rect.left !== c) return;
	const col = cols[c];
	const text = cell.textContent;
	const picked = PICKED_TYPES.includes(col.type);
	const files = col.type === "file" ? filesOf(cell) : [];
	const editing = pos === cursor && !picked;
	const hasLink = LINK_TYPES.includes(col.type) && cell.rangeHasMark(0, cell.content.size, schema.marks.link);
	// Worked out from the words alone: the chips are only made when ProseMirror draws a widget it hasn't got.
	const hide = picked || (!editing && !hasLink && showsSomething(col, text));
	decos.push(Decoration.node(pos, pos + cell.nodeSize, { class: `sm-cell${hide ? " sm-cell--shown" : ""}`, "data-type": col.type }));
	if (!hide) return;
	const key = `v:${col.type}:${JSON.stringify(col)}:${text}:${files.map((f) => f.src?.length || f.name).join("|")}`;
	decos.push(
		Decoration.widget(
			pos + 1,
			(view, getPos) => {
				const box = el("span", "sm-widget");
				box.contentEditable = "false";
				box.append(cellDisplay(document, col, text, { files }) || el("span", "sm-show"));
				box.addEventListener("mousedown", (e) => e.preventDefault());
				box.addEventListener("click", (e) => {
					const at = getPos();
					if (at == null) return;
					const where = smartCellAt(view.state.doc, at);
					if (where) hosts.get(view)?.act(where, box, e);
				});
				return box;
			},
			{ side: -1, key, ignoreSelection: true, stopEvent: () => true },
		),
	);
}

/** A smart table's decorations: its header's types and icons, and every body cell's. */
function tableDecos(node, tablePos, cursor) {
	const decos = [];
	const t = { table: node, tableStart: tablePos + 1, map: TableMap.get(node) };
	const cols = columnsOf(t);
	for (let c = 0; c < t.map.width; c++) {
		const head = cellRef(t, 0, c);
		decos.push(Decoration.node(head.pos, head.pos + head.node.nodeSize, { class: "sm-head", "data-type": cols[c].type }));
		if (node.attrs.icons) decos.push(Decoration.widget(head.pos + 1, () => typeIconEl(document, cols[c].type, cols[c].icon), { side: -1, key: `ic:${cols[c].type}:${cols[c].icon || ""}`, ignoreSelection: true }));
	}
	for (let r = 1; r < t.map.height; r++) for (let c = 0; c < t.map.width; c++) cellDecos(t, r, c, cols, cursor, decos);
	return decos;
}

/** Every smart table's decorations, for a whole document. */
export function decorate(state) {
	const decos = [];
	const cursor = cursorCell(state);
	state.doc.descendants((node, tablePos) => {
		// Only into what can hold a table, never into paragraphs' words.
		if (node.type !== nodes.table) return node.isBlock && !node.isTextblock;
		if (node.attrs.smart) decos.push(...tableDecos(node, tablePos, cursor));
		return false;
	});
	return DecorationSet.create(state.doc, decos);
}

/** The table holding `pos` in `doc`: { node, pos }, or null. */
function tableAround(doc, pos) {
	if (pos < 0 || pos > doc.content.size) return null;
	const $pos = doc.resolve(pos);
	for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === nodes.table) return { node: $pos.node(d), pos: $pos.before(d) };
	return null;
}

/** The body cell (r ≥ 1) holding both `from` and `to`: { r, c }, or null. */
function bodyCellAround(t, from, to) {
	const $from = t.doc.resolve(from);
	for (let d = $from.depth; d > 0; d--) {
		const role = $from.node(d).type.spec.tableRole;
		if (role !== "cell" && role !== "header_cell") continue;
		const start = $from.before(d);
		if (to > start + $from.node(d).nodeSize || $from.node(d - 2) !== t.table) return null;
		const rect = t.map.findCell(start - t.tableStart);
		return rect.top >= 1 ? { r: rect.top, c: rect.left } : null;
	}
	return null;
}

/** The decorations that start inside [from, to): one cell's, or one table's. */
const decosIn = (set, from, to) => set.find(from, to).filter((d) => d.from >= from && d.from < to);

/**
 * The decorations after a change: typing in a cell redoes that cell, and the
 * cells the cursor left and went to (their words show or hide); a change to a
 * table's setup or rows redoes that table; tables the change never reached
 * are only moved along. Redrawing every cell of every table on each key made
 * typing in a big table slow.
 */
export function nextDecorations(tr, prev, state) {
	const cursor = cursorCell(state);
	if (!tr.docChanged && cursor === prev.cursor) return prev;
	const doc = state.doc;
	let set = tr.docChanged ? prev.set.map(tr.mapping, doc) : prev.set;
	const oldCursor = prev.cursor < 0 ? -1 : tr.mapping.map(prev.cursor, 1);
	const tables = new Map(); // table pos -> { node, full, cells: Map }
	const touch = (found) => {
		if (!found) return null;
		if (!tables.has(found.pos)) tables.set(found.pos, { node: found.node, full: false, cells: new Map() });
		return tables.get(found.pos);
	};
	const ranges = tr.docChanged ? changedRanges(tr) : [];
	for (const [a, b] of ranges) {
		const from = Math.max(0, Math.min(a, doc.content.size));
		const to = Math.max(from, Math.min(b, doc.content.size));
		// Every table the change reaches into (or that was replaced whole).
		doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), (node, pos) => {
			if (node.type !== nodes.table) return node.isBlock && !node.isTextblock;
			const entry = touch({ node, pos });
			const t = { doc, table: node, tableStart: pos + 1, map: TableMap.get(node) };
			const cell = from > pos && to < pos + node.nodeSize ? bodyCellAround(t, from, to) : null;
			if (cell) entry.cells.set(`${cell.r}-${cell.c}`, cell);
			else entry.full = true;
			return false;
		});
	}
	for (const at of [cursor, oldCursor]) {
		if (at < 0) continue;
		const found = tableAround(doc, at + 1);
		const entry = touch(found);
		if (!entry) continue;
		const t = { doc, table: found.node, tableStart: found.pos + 1, map: TableMap.get(found.node) };
		const cell = bodyCellAround(t, at + 1, at + 1);
		if (cell) entry.cells.set(`${cell.r}-${cell.c}`, cell);
	}
	for (const [pos, entry] of tables) {
		const { node } = entry;
		if (entry.full || !node.attrs.smart) {
			set = set.remove(decosIn(set, pos, pos + node.nodeSize));
			if (node.attrs.smart) set = set.add(doc, tableDecos(node, pos, cursor));
			continue;
		}
		const t = { table: node, tableStart: pos + 1, map: TableMap.get(node) };
		const cols = columnsOf(t);
		const decos = [];
		for (const { r, c } of entry.cells.values()) {
			const { pos: cellPos, node: cell } = cellRef(t, r, c);
			set = set.remove(decosIn(set, cellPos, cellPos + cell.nodeSize));
			cellDecos(t, r, c, cols, cursor, decos);
		}
		if (decos.length) set = set.add(doc, decos);
	}
	return { set, cursor };
}
