// Smart tables in the body editor (models/smart-table.js has the rules):
//   - each cell shows what its column's type makes of its words: chips for
//     selects, links, emails and phones, a box for a checkbox, a date, a
//     formatted number, pictures and file chips. Typed types (number, URL,
//     email, phone) show their words again while the cursor is in the cell;
//     picked types (select, multi-select, date, checkbox, file) open a
//     picker on a tap, Enter or a letter, and Backspace clears them
//   - a header shows its column's type icon (the table's Column icons switch)
//   - the Calculate row under the table: tap a column's spot to pick a sum,
//     a count, a percent… ("?" says what each one does)
//   - the column menu's Type, Number format, Decimal places and Sort, and
//     the table's Turn into smart table / plain table (views/editor/table-controls.js
//     asks colItems() and tableItems() for them)
// The pickers are `position: fixed` panels on <body>, like the table menus.
import "../../styles/editor/smart-table.css";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { CellSelection, TableMap, updateColumnsOnResize } from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema, tableHeaders } from "../../models/markdown-schema.js";
import { changedRanges } from "./changed-blocks.js";
import {
	calcGroups,
	calcsFor,
	checkboxText,
	cleanColumn,
	cleanIcon,
	compareCells,
	convertText,
	currencies,
	currencyName,
	currencySymbol,
	dateLabel,
	DECIMALS,
	guessType,
	isChecked,
	LINK_TYPES,
	NUMBER_FORMATS,
	nextOptionColor,
	OPTION_COLORS,
	optionName,
	optionsFrom,
	PICKED_TYPES,
	readDate,
	readNumber,
	readTypedDate,
	readPicks,
	SMART_TYPES,
} from "../../models/smart-table.js";
import { recentCurrencies, rememberCurrency } from "../../models/recent-currencies.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { showSheet, toast } from "../components/sheet.js";
import { openIconPicker } from "./icon-picker.js";
import { calcEl, cellDisplay, chipEl, TYPE_ICONS, typeIconEl } from "../smart-cells.js";

const { nodes } = schema;
const smartKey = new PluginKey("smartTable");
const COLOR_NAMES = { default: "Default", gray: "Gray", brown: "Brown", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink", red: "Red" };
const canHover = () => window.matchMedia("(hover: hover)").matches;

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

// ── Reading a table ───────────────────────────────────────────────────────

/** The table at `tablePos`: { table, tableStart, map }, or null. */
function tableAt(doc, tablePos) {
	const table = tablePos != null && tablePos >= 0 && tablePos < doc.content.size ? doc.nodeAt(tablePos) : null;
	return table && table.type === nodes.table ? { table, tableStart: tablePos + 1, map: TableMap.get(table) } : null;
}

/** Each column's setup, from its header cell. */
function columnsOf({ table, map }) {
	return Array.from({ length: map.width }, (_, c) => cleanColumn(table.nodeAt(map.map[c])?.attrs.col));
}

/** The cell at grid row r, column c: { pos (in the doc), node }. */
function cellRef(t, r, c) {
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
function filesOf(cell) {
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
function smartCellAt(doc, pos) {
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
const cellPicked = (doc, cellPos) => CellSelection.create(doc, cellPos);

/** Puts new words (or inline nodes) in cell (r, c) of the table at tablePos. */
function setCell(view, { tablePos, r, c }, text, inline) {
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
function setColumn(view, tablePos, c, col, texts) {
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
function columnTexts(t, c) {
	const out = [];
	for (let r = 1; r < t.map.height; r++) if (startsAt(t, r, c)) out.push(cellRef(t, r, c).node.textContent);
	return out;
}

/** Makes column c a column of `type`, keeping what it can of its cells. */
function setType(view, tablePos, c, type) {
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

// ── Decorations ───────────────────────────────────────────────────────────

/** The cell (doc position) the cursor is in, if it's a plain cursor. */
function cursorCell(state) {
	const { $head } = state.selection;
	if (!state.selection.empty && !(state.selection instanceof TextSelection)) return -1;
	for (let d = $head.depth; d > 0; d--) {
		const role = $head.node(d).type.spec.tableRole;
		if (role === "cell" || role === "header_cell") return $head.before(d);
	}
	return -1;
}

// Each editor's pickers (the Notepad and the reader's notes can both be open).
const hosts = new WeakMap();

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
function decorate(state) {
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
function nextDecorations(tr, prev, state) {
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

// ── The table view ─────────────────────────────────────────────────────────

/** Columns no one has sized take this much room at least (prosemirror-tables' resizing reads it too). */
export const CELL_MIN = 120;

/**
 * Every table in the editor, laid out as prosemirror-tables expects for
 * dragging column widths: a box that scrolls sideways (`.tableWrapper`), and
 * in it the table, its <colgroup> first (each column's width), its rows, and
 * for a smart table the Calculate row, a <tfoot> outside the editable rows,
 * so its cells sit under their columns with nothing to measure.
 */
export class TableView {
	constructor(node, view, getPos) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.dom = el("div", "tableWrapper");
		this.table = this.dom.appendChild(document.createElement("table"));
		this.table.style.setProperty("--default-cell-min-width", `${CELL_MIN}px`);
		this.colgroup = this.table.appendChild(document.createElement("colgroup"));
		this.contentDOM = this.table.appendChild(document.createElement("tbody"));
		this.foot = null;
		this.sig = "";
		this.paint();
	}

	paint() {
		const { attrs } = this.node;
		const cls = [attrs.pinRow && "table--pin-row", attrs.pinCol && "table--pin-col", attrs.smart && "table--smart"].filter(Boolean).join(" ");
		if (this.table.className !== cls) this.table.className = cls;
		this.dom.classList.toggle("tableWrapper--full", !!attrs.full);
		updateColumnsOnResize(this.node, this.colgroup, this.table, CELL_MIN);
		if (!attrs.smart) {
			this.foot?.remove();
			this.foot = null;
			this.sig = "";
			return;
		}
		const t = { table: this.node, tableStart: 0, map: TableMap.get(this.node) };
		const cols = columnsOf(t);
		// Typing in a column with nothing to calculate changes nothing here.
		const texts = cols.map((col, c) => (col.calc ? columnTexts(t, c) : []));
		const sig = JSON.stringify([cols, texts]);
		if (!this.foot) {
			this.foot = el("tfoot", "sm-tfoot");
			this.foot.contentEditable = "false";
			this.table.append(this.foot);
		}
		if (sig === this.sig) return;
		this.sig = sig;
		const tr = el("tr");
		cols.forEach((col, c) => {
			const td = el("td", "sm-foot");
			const shown = calcEl(document, col, texts[c]);
			if (!shown.childNodes.length) shown.append(el("span", "sm-calc__hint", "Calculate"));
			td.append(shown);
			td.title = shown.title || "Calculate";
			td.tabIndex = 0;
			td.setAttribute("role", "button");
			td.setAttribute("aria-label", `Calculate: ${shown.title || "none"}`);
			const open = () => {
				const tablePos = this.getPos();
				if (tablePos != null) hosts.get(this.view)?.openCalc(tablePos, c, td);
			};
			td.addEventListener("mousedown", (e) => e.preventDefault());
			td.addEventListener("click", open);
			td.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					open();
				}
			});
			tr.append(td);
		});
		this.foot.replaceChildren(tr);
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.paint();
		return true;
	}

	ignoreMutation(m) {
		if (m.type === "selection") return false;
		if (this.foot && this.foot.contains(m.target)) return true;
		return m.target === this.dom || m.target === this.table || this.colgroup.contains(m.target);
	}

	stopEvent(e) {
		return !!this.foot && this.foot.contains(e.target);
	}
}

// ── Pickers ───────────────────────────────────────────────────────────────

class Pickers {
	constructor(view) {
		this.view = view;
		this.pop = el("div", "pm-table-menu sm-pop");
		this.pop.hidden = true;
		this.pop.setAttribute("role", "dialog");
		// Calculate's lists beside its menu, and the card that says what an option does.
		this.side = el("div", "pm-table-menu sm-pop sm-pop--side");
		this.side.setAttribute("role", "menu");
		this.tip = el("div", "sm-tip");
		this.tip.setAttribute("role", "tooltip");
		this.side.hidden = this.tip.hidden = true;
		document.body.append(this.pop, this.side, this.tip);
		this.where = null;
		this.onDown = (e) => {
			if (this.pop.hidden || [this.pop, this.side, this.tip].some((p) => p.contains(e.target))) return;
			if (e.target instanceof Element && e.target.closest(".sm-widget, .sm-foot")) return;
			// A press in the note gives the editor its focus back first: taking it
			// from the picker's search box afterwards, the editor would put its old
			// selection back over the spot pressed (it does that ~20ms after a focus).
			this.close(this.view.dom.contains(e.target));
		};
		this.onKey = (e) => {
			// Escape closes the picker only: never the Notepad around it too.
			if (e.key === "Escape" && !this.pop.hidden) {
				e.preventDefault();
				e.stopImmediatePropagation();
				this.close();
			}
		};
		document.addEventListener("pointerdown", this.onDown, true);
		window.addEventListener("keydown", this.onKey, true);
	}

	close(refocus = true) {
		if (this.pop.hidden) return;
		this.pop.hidden = true;
		this.pop.replaceChildren();
		this.hideSide();
		this.where = null;
		if (refocus && !this.view.isDestroyed) this.view.focus();
	}

	/** Shows the panel under `anchor` (an element or a { left, top, bottom } box). */
	place(anchor) {
		this.pop.hidden = false;
		const r = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor;
		const { width, height } = this.pop.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		let left = Math.min(Math.max(8, r.left), vw - width - 8);
		let top = r.bottom + 4;
		if (top + height > vh - 8) top = Math.max(8, r.top - height - 4);
		this.pop.style.left = `${Math.round(left)}px`;
		this.pop.style.top = `${Math.round(top)}px`;
	}

	/** The current words of the picked cell. */
	text(where = this.where) {
		const t = tableAt(this.view.state.doc, where.tablePos);
		return t && where.r < t.map.height && where.c < t.map.width ? cellRef(t, where.r, where.c).node.textContent : "";
	}

	/** A tap (or Enter, or a letter) on a smart cell. */
	act(where, anchor, e, query = "") {
		const { type } = where.col;
		if (type === "checkbox") {
			setCell(this.view, where, checkboxText(!isChecked(this.text(where))));
			return;
		}
		if (!PICKED_TYPES.includes(type)) {
			// A typed cell: show its words to change them, unless a link is opened.
			if (e && (e.metaKey || e.ctrlKey)) {
				const link = anchor.querySelector?.("a[href]");
				if (link) window.open(link.href, "_blank", "noopener");
			}
			const t = tableAt(this.view.state.doc, where.tablePos);
			if (!t) return;
			const { pos, node } = cellRef(t, where.r, where.c);
			this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(this.view.state.doc.resolve(pos + node.nodeSize - 2), -1)));
			this.view.focus();
			return;
		}
		this.where = where;
		// The cursor goes into the cell, so a column picked in a menu before isn't typed over.
		const t = tableAt(this.view.state.doc, where.tablePos);
		if (t) this.view.dispatch(this.view.state.tr.setSelection(cellPicked(this.view.state.doc, cellRef(t, where.r, where.c).pos)));
		const cell = anchor instanceof Element ? anchor.closest("td, th") || anchor : anchor;
		if (type === "select" || type === "multi") this.openOptions(cell, query);
		else if (type === "date") this.openDate(cell, query);
		else if (type === "file") this.openFiles(cell);
	}

	/** The column's setup as it is now. */
	col() {
		const t = tableAt(this.view.state.doc, this.where.tablePos);
		return t ? columnsOf(t)[this.where.c] : this.where.col;
	}

	// ── Select and multi-select ──────────────────────────────────────────

	openOptions(anchor, query = "") {
		const multi = this.where.col.type === "multi";
		const state = { query, index: 0 };
		const draw = () => {
			const col = this.col();
			const options = col.options || [];
			const picks = multi ? readPicks(this.text()) : [this.text().trim()].filter(Boolean);
			const lower = picks.map((p) => p.toLowerCase());
			this.pop.replaceChildren();
			// The picks so far, each with an ×.
			const top = el("div", "sm-picks");
			for (const name of picks) {
				const chip = chipEl(document, name, options.find((o) => o.name.toLowerCase() === name.toLowerCase())?.color);
				const x = el("button", "sm-chip__x");
				x.type = "button";
				x.setAttribute("aria-label", `Remove ${name}`);
				x.textContent = "×";
				x.addEventListener("click", () => {
					this.pick(picks.filter((p) => p !== name), multi);
					draw();
				});
				chip.append(x);
				top.append(chip);
			}
			const input = el("input", "pm-table-menu__search");
			input.type = "text";
			input.placeholder = picks.length && multi ? "Add another…" : "Search or add an option…";
			input.setAttribute("aria-label", "Search or add an option");
			input.value = state.query;
			top.append(input);
			this.pop.append(top, el("div", "pm-table-menu__label", "Pick an option or make one"));
			const q = state.query.trim().toLowerCase();
			const shown = options.filter((o) => !q || o.name.toLowerCase().includes(q));
			const exact = options.some((o) => o.name.toLowerCase() === q);
			const rows = shown.map((o) => ({ option: o }));
			if (q && !exact) rows.push({ create: optionName(state.query) });
			state.index = Math.min(state.index, Math.max(0, rows.length - 1));
			rows.forEach((row, i) => {
				const b = el("div", "pm-table-menu__item sm-opt");
				b.setAttribute("role", "option");
				b.classList.toggle("is-current", i === state.index && !!q);
				if (row.create) {
					b.append(el("span", "sm-opt__make", "Make"), chipEl(document, row.create, nextOptionColor(options)));
				} else {
					b.setAttribute("aria-selected", String(lower.includes(row.option.name.toLowerCase())));
					b.append(chipEl(document, row.option.name, row.option.color));
					if (lower.includes(row.option.name.toLowerCase())) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
					const more = el("button", "sm-opt__more");
					more.type = "button";
					more.setAttribute("aria-label", `Change ${row.option.name}`);
					more.textContent = "…";
					more.addEventListener("click", (e) => {
						e.stopPropagation();
						this.editOption(anchor, row.option, () => this.openOptions(anchor));
					});
					b.append(more);
				}
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => choose(row));
				this.pop.append(b);
			});
			if (!rows.length) this.pop.append(el("div", "pm-table-menu__empty", "No options yet: type one"));
			input.addEventListener("input", () => {
				state.query = input.value;
				state.index = 0;
				draw();
			});
			input.addEventListener("keydown", (e) => {
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					if (rows.length) state.index = (state.index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
					state.query = input.value;
					draw();
				} else if (e.key === "Enter") {
					e.preventDefault();
					if (rows[state.index] && (q || !multi)) choose(rows[state.index]);
					else if (!q) this.close();
				} else if (e.key === "Backspace" && !input.value && picks.length) {
					e.preventDefault();
					this.pick(picks.slice(0, -1), multi);
					draw();
				}
			});
			this.place(anchor);
			if (canHover() || query) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		};
		const choose = (row) => {
			let name = row.option?.name;
			if (row.create) {
				const col = this.col();
				name = row.create;
				if (!name) return;
				setColumn(this.view, this.where.tablePos, this.where.c, { ...col, options: [...(col.options || []), { name, color: nextOptionColor(col.options) }] });
			}
			const picks = multi ? readPicks(this.text()) : [];
			const has = picks.some((p) => p.toLowerCase() === name.toLowerCase());
			if (multi) {
				this.pick(has ? picks.filter((p) => p.toLowerCase() !== name.toLowerCase()) : [...picks, name], true);
				state.query = "";
				draw();
			} else {
				this.pick([name], false);
				this.close();
			}
		};
		draw();
	}

	pick(names, multi) {
		setCell(this.view, this.where, multi ? names.join(", ") : names[0] || "");
	}

	/** An option's name, color and Delete. */
	editOption(anchor, option, back) {
		const { tablePos, c } = this.where;
		this.pop.replaceChildren();
		const name = el("input", "pm-table-menu__search");
		name.type = "text";
		name.value = option.name;
		name.setAttribute("aria-label", "Option name");
		const rename = () => {
			const next = optionName(name.value);
			const now = this.col();
			if (!next || next === option.name || (now.options || []).some((o) => o.name.toLowerCase() === next.toLowerCase() && o !== option)) return;
			const multi = now.type === "multi";
			const swap = (text) => (multi ? readPicks(text).map((p) => (p.toLowerCase() === option.name.toLowerCase() ? next : p)).join(", ") : text.trim().toLowerCase() === option.name.toLowerCase() ? next : null);
			setColumn(this.view, tablePos, c, { ...now, options: now.options.map((o) => (o.name === option.name ? { ...o, name: next } : o)) }, swap);
			option = { ...option, name: next };
		};
		name.addEventListener("change", rename);
		name.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				rename();
				back();
			}
		});
		this.pop.append(name);
		const del = el("button", "pm-table-menu__item is-danger", "Delete option");
		del.type = "button";
		del.addEventListener("click", () => {
			const now = this.col();
			const multi = now.type === "multi";
			const drop = (text) => (multi ? readPicks(text).filter((p) => p.toLowerCase() !== option.name.toLowerCase()).join(", ") : text.trim().toLowerCase() === option.name.toLowerCase() ? "" : null);
			setColumn(this.view, tablePos, c, { ...now, options: now.options.filter((o) => o.name !== option.name) }, drop);
			back();
		});
		this.pop.append(del, el("div", "pm-table-menu__rule"), el("div", "pm-table-menu__label", "Color"));
		for (const color of OPTION_COLORS) {
			const b = el("button", "pm-table-menu__item");
			b.type = "button";
			b.setAttribute("role", "menuitemradio");
			b.setAttribute("aria-checked", String(option.color === color));
			const dot = el("span", "sm-dot");
			dot.dataset.color = color;
			b.append(dot, el("span", null, COLOR_NAMES[color]));
			if (option.color === color) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", () => {
				const now = this.col();
				setColumn(this.view, tablePos, c, { ...now, options: now.options.map((o) => (o.name === option.name ? { ...o, color } : o)) });
				option = { ...option, color };
				this.editOption(anchor, option, back);
			});
			this.pop.append(b);
		}
		this.place(anchor);
		if (canHover()) name.focus();
	}

	// ── Date ─────────────────────────────────────────────────────────────

	/** The calendar, with a box on top to type the date instead ("Dec 25", "12/25/2026", "tomorrow"). */
	openDate(anchor, typed = "") {
		let picked = readDate(this.text());
		const today = new Date();
		let shown = picked ? new Date(`${picked}T12:00:00`) : today;
		shown = new Date(shown.getFullYear(), shown.getMonth(), 1);
		const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		// Kept across redraws, so the words typed stay while the month changes under them.
		const input = el("input", "pm-table-menu__search sm-cal__input");
		input.type = "text";
		input.placeholder = "Type a date, like Dec 25";
		input.setAttribute("aria-label", "Type a date");
		input.value = typed;
		const hint = el("p", "sm-cal__hint");
		hint.setAttribute("aria-live", "polite");
		const read = () => {
			const day = readTypedDate(input.value);
			hint.textContent = !input.value.trim() ? "" : day ? dateLabel(day) : "Can't read that date yet";
			hint.classList.toggle("is-odd", !!input.value.trim() && !day);
			if (day) {
				picked = day;
				const at = new Date(`${day}T12:00:00`);
				shown = new Date(at.getFullYear(), at.getMonth(), 1);
			}
			return day;
		};
		input.addEventListener("input", () => {
			read();
			draw();
			input.focus();
		});
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			const day = read();
			if (!day) return;
			setCell(this.view, this.where, day);
			this.close();
		});
		const draw = () => {
			this.pop.replaceChildren(input, hint);
			const cal = el("div", "cal sm-cal");
			const nav = el("div", "cal__nav");
			const step = (label, by, glyph) => {
				const b = el("button", "iconbtn cal__step", glyph);
				b.type = "button";
				b.setAttribute("aria-label", label);
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					shown = new Date(shown.getFullYear(), shown.getMonth() + by, 1);
					draw();
				});
				return b;
			};
			const month = el("p", "cal__month", shown.toLocaleDateString(undefined, { month: "long", year: "numeric" }));
			month.setAttribute("aria-live", "polite");
			nav.append(step("Previous month", -1, "‹"), month, step("Next month", 1, "›"));
			const week = el("div", "cal__week");
			week.setAttribute("aria-hidden", "true");
			for (let i = 0; i < 7; i++) week.append(el("span", null, new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: "narrow" })));
			const days = el("div", "cal__days");
			for (let i = 0; i < shown.getDay(); i++) days.append(el("span", "cal__blank"));
			const count = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
			for (let day = 1; day <= count; day++) {
				const d = new Date(shown.getFullYear(), shown.getMonth(), day);
				const b = el("button", "cal__day", String(day));
				b.type = "button";
				b.setAttribute("aria-label", d.toLocaleDateString(undefined, { dateStyle: "full" }));
				b.setAttribute("aria-pressed", String(iso(d) === picked));
				if (iso(d) === iso(today)) b.classList.add("cal__day--today");
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					setCell(this.view, this.where, iso(d));
					this.close();
				});
				days.append(b);
			}
			cal.append(nav, week, days);
			const foot = el("div", "sm-cal__foot");
			const todayBtn = el("button", "sm-cal__btn", "Today");
			todayBtn.type = "button";
			todayBtn.addEventListener("click", () => {
				setCell(this.view, this.where, iso(today));
				this.close();
			});
			const clear = el("button", "sm-cal__btn", "Clear");
			clear.type = "button";
			clear.addEventListener("click", () => {
				setCell(this.view, this.where, "");
				this.close();
			});
			foot.append(todayBtn, clear);
			this.pop.append(cal, foot);
			this.place(anchor);
		};
		if (typed) read();
		draw();
		if (canHover() || typed) {
			input.focus();
			input.setSelectionRange(input.value.length, input.value.length);
		}
	}

	// ── Files ────────────────────────────────────────────────────────────

	/** The cell's pieces as inline nodes: pictures, and names linked to their files. */
	inlineOf(items) {
		const out = [];
		items.forEach((f, i) => {
			if (i) out.push(schema.text(" "));
			if (f.image) out.push(nodes.image.create({ src: f.src, alt: f.name || "", title: "" }));
			else out.push(schema.text(f.name || "File", [schema.marks.link.create({ href: f.href, title: null })]));
		});
		return out;
	}

	cellFiles() {
		const t = tableAt(this.view.state.doc, this.where.tablePos);
		return t ? filesOf(cellRef(t, this.where.r, this.where.c).node) : [];
	}

	openFiles(anchor) {
		const draw = () => {
			const items = this.cellFiles();
			this.pop.replaceChildren(el("div", "pm-table-menu__label", items.length ? "In this cell" : "No files yet"));
			items.forEach((f, i) => {
				const row = el("div", "pm-table-menu__item sm-file-row");
				if (f.image) {
					const img = el("img", "sm-pic");
					img.src = f.src;
					img.alt = "";
					row.append(img, el("span", null, f.name || "Picture"));
				} else row.append(chipEl(document, f.name || "File"));
				const x = el("button", "sm-opt__more", "×");
				x.type = "button";
				x.setAttribute("aria-label", `Take out ${f.name || "this file"}`);
				x.addEventListener("click", () => {
					const rest = items.filter((_, k) => k !== i);
					setCell(this.view, this.where, "", this.inlineOf(rest));
					draw();
				});
				row.append(x);
				this.pop.append(row);
			});
			const add = el("button", "pm-table-menu__item sm-file-add");
			add.type = "button";
			add.innerHTML = `${TYPE_ICONS.file}<span>Add a file or picture</span>`;
			add.addEventListener("click", () => this.chooseFiles(draw));
			this.pop.append(add);
			this.place(anchor);
		};
		draw();
	}

	chooseFiles(redraw) {
		const where = this.where;
		const input = document.createElement("input");
		input.type = "file";
		input.multiple = true;
		input.addEventListener("change", async () => {
			const files = Array.from(input.files || []);
			if (!files.length) return;
			const added = [];
			for (const file of files.filter((f) => f.type.startsWith("image/"))) {
				try {
					added.push({ image: true, src: await fileToDataURL(file), name: file.name });
				} catch (_) {
					toast(`Couldn't read ${file.name}`);
				}
			}
			const others = files.filter((f) => !f.type.startsWith("image/"));
			if (others.length) {
				// The Notepad keeps other files with the note (controllers/composer/attachments.js);
				// the cell links to each by its id.
				const metas = await new Promise((resolve) => {
					const ask = new CustomEvent("sy-cell-files", { bubbles: true, detail: { files: others, done: resolve } });
					this.view.dom.dispatchEvent(ask);
					if (!ask.defaultPrevented) resolve(null);
				});
				if (!metas) toast("Only pictures can go in a cell here. Other files can in the Notepad");
				else for (const m of metas) added.push({ name: m.name, href: `#file-${m.id}` });
			}
			if (!added.length || this.view.isDestroyed) return;
			this.where = where;
			setCell(this.view, where, "", this.inlineOf([...this.cellFiles(), ...added]));
			if (!this.pop.hidden) redraw();
		});
		input.click();
	}

	// ── Calculate ────────────────────────────────────────────────────────

	/**
	 * The Calculate menu: None, then Count ›, Percent › and More options ›,
	 * each opening its list beside it (over it on a phone). Pointing at an
	 * option, or its "?", shows a card beside the list: what the row under
	 * the table would say ("COUNT 4") and what the option does.
	 */
	openCalc(tablePos, c, anchor) {
		const t = tableAt(this.view.state.doc, tablePos);
		if (!t) return;
		this.where = { tablePos, r: 0, c, col: columnsOf(t)[c] };
		const col = this.where.col;
		const current = col.calc || null;
		const set = (id) => {
			setColumn(this.view, tablePos, c, { ...this.col(), calc: id || undefined });
			this.close();
		};
		const row = (parent, label, { checked = false, more = false, onPick, onPoint } = {}) => {
			const b = el("div", "pm-table-menu__item sm-calc-row");
			b.setAttribute("role", more ? "menuitem" : "menuitemradio");
			b.tabIndex = 0;
			if (more) b.setAttribute("aria-haspopup", "menu");
			else b.setAttribute("aria-checked", String(checked));
			b.append(el("span", null, label));
			if (checked) b.insertAdjacentHTML("beforeend", `<span class="sm-opt__on" aria-hidden="true">✓</span>`);
			if (more) b.insertAdjacentHTML("beforeend", `<span class="sm-calc-row__more" aria-hidden="true">›</span>`);
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", onPick);
			b.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && onPoint?.());
			b.addEventListener("focus", () => onPoint?.());
			b.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " " || (more && e.key === "ArrowRight")) {
					e.preventDefault();
					onPick();
				} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					const rows = [...parent.querySelectorAll(".sm-calc-row")];
					rows[(rows.indexOf(b) + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
				} else if (e.key === "ArrowLeft" && parent === this.side) {
					e.preventDefault();
					this.hideSide();
					this.pop.querySelector(".sm-calc-row.is-open")?.focus();
				}
			});
			parent.append(b);
			return b;
		};
		const groups = calcGroups(col.type);
		const openGroup = (g, from, focus) => {
			this.pop.querySelectorAll(".sm-calc-row").forEach((r) => r.classList.toggle("is-open", r === from));
			this.side.replaceChildren(el("div", "pm-table-menu__label", g.label));
			for (const k of g.items) {
				const b = row(this.side, k.label, { checked: current === k.id, onPick: () => set(k.id), onPoint: () => this.showTip(k, b) });
				const q = el("button", "sm-help", "?");
				q.type = "button";
				q.setAttribute("aria-label", `What ${k.label} does`);
				q.addEventListener("mousedown", (e) => e.preventDefault());
				q.addEventListener("click", (e) => {
					e.stopPropagation();
					this.showTip(k, b, true);
				});
				b.append(q);
			}
			this.side.hidden = false;
			this.beside(this.side, this.pop, from);
			if (focus) this.side.querySelector(".sm-calc-row")?.focus();
		};
		this.pop.replaceChildren(el("div", "pm-table-menu__label", "Calculate"));
		this.hideSide();
		row(this.pop, "None", { checked: !current, onPick: () => set(null), onPoint: () => this.hideSide() });
		for (const g of groups) {
			const holds = g.items.some((k) => k.id === current);
			const b = row(this.pop, g.label, { checked: holds, more: true, onPick: () => openGroup(g, b, true), onPoint: () => openGroup(g, b, false) });
		}
		this.place(anchor);
		this.pop.querySelector(".sm-calc-row")?.focus();
	}

	/** Puts `panel` beside `menu`, its top at `row`; over the menu where there's no room. */
	beside(panel, menu, row) {
		const r = row.getBoundingClientRect();
		const m = menu.getBoundingClientRect();
		const { width, height } = panel.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		let left = m.right + 4;
		if (left + width > vw - 8) left = m.left - width - 4;
		if (left < 8) left = Math.min(m.left + 16, vw - width - 8);
		panel.style.left = `${Math.round(Math.max(8, left))}px`;
		panel.style.top = `${Math.round(Math.max(8, Math.min(r.top - 6, vh - height - 8)))}px`;
	}

	/** The card beside a Calculate option: a little table with what its row would say, and what it does. */
	showTip(kind, row, toggle = false) {
		if (toggle && !this.tip.hidden && this.tip.dataset.kind === kind.id) {
			this.tip.hidden = true;
			return;
		}
		this.tip.dataset.kind = kind.id;
		const art = el("div", "sm-tip__art");
		art.setAttribute("aria-hidden", "true");
		for (const w of [80, 55, 70]) {
			const line = el("span", "sm-tip__line");
			line.style.width = `${w}%`;
			art.append(line);
		}
		const result = el("div", "sm-tip__result");
		result.append(el("span", "sm-calc__name", kind.short), el("span", "sm-tip__value", kind.example));
		art.append(result);
		this.tip.replaceChildren(art, el("p", "sm-tip__text", kind.help));
		this.tip.hidden = false;
		// Right of the list; else left of the whole menu; else under the list. Never over a menu.
		const r = row.getBoundingClientRect();
		const side = this.side.getBoundingClientRect();
		const menu = this.pop.getBoundingClientRect();
		const { width, height } = this.tip.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		const leftEdge = Math.min(side.left, menu.left);
		let left = side.right + 6;
		let top = r.top;
		if (left + width > vw - 8) left = leftEdge - width - 6;
		if (left < 8) {
			left = side.left;
			top = side.bottom + 6;
		}
		this.tip.style.left = `${Math.round(Math.max(8, Math.min(left, vw - width - 8)))}px`;
		this.tip.style.top = `${Math.round(Math.max(8, Math.min(top, vh - height - 8)))}px`;
	}

	hideSide() {
		this.side.hidden = true;
		this.tip.hidden = true;
		this.pop.querySelectorAll(".sm-calc-row.is-open").forEach((r) => r.classList.remove("is-open"));
	}

	destroy() {
		document.removeEventListener("pointerdown", this.onDown, true);
		window.removeEventListener("keydown", this.onKey, true);
		this.pop.remove();
		this.side.remove();
		this.tip.remove();
	}
}

// ── Menu items for table-controls.js ──────────────────────────────────────

/** The column menu's smart items: Type, Number format, Decimal places. */
export function colItems(view, tablePos, c, icons) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t || !t.table.attrs.smart) return [];
	const col = columnsOf(t)[c];
	// The column's own icon, picked like a callout's: any Lucide icon or an emoji.
	const pickIcon = () => {
		const head = cellRef(t, 0, c);
		const anchor = view.nodeDOM(head.pos);
		if (!(anchor instanceof Element)) return;
		openIconPicker(
			anchor,
			col.icon || "",
			(icon) => {
				const now = tableAt(view.state.doc, tablePos);
				if (!now) return;
				setColumn(view, tablePos, c, { ...columnsOf(now)[c], icon: cleanIcon(icon) || undefined });
				// An icon picked shows: the table's Column icons go on.
				const table = view.state.doc.nodeAt(tablePos);
				if (table && !table.attrs.icons) view.dispatch(view.state.tr.setNodeMarkup(tablePos, null, { ...table.attrs, icons: true }));
				view.focus();
			},
			() => {},
			// Only icons and emoji: the callout presets are no use on a column.
			{ presets: false },
		);
	};
	const items = [
		{
			label: "Icon",
			keys: "emoji symbol picture header",
			icon: icons.icon,
			run: pickIcon,
		},
		...(col.icon ? [{ label: "Reset icon", keys: "type default remove", icon: TYPE_ICONS[col.type], run: () => setColumn(view, tablePos, c, { ...col, icon: undefined }) }] : []),
		{
			label: "Type",
			keys: "kind number select date checkbox file url email phone",
			icon: TYPE_ICONS[col.type],
			submenu: () => ({
				title: "Type",
				items: SMART_TYPES.map((type) => ({ label: type.label, icon: TYPE_ICONS[type.id], checked: col.type === type.id, run: () => setType(view, tablePos, c, type.id) })),
			}),
		},
	];
	items.push({
		label: "Calculate",
		keys: "sum count average percent total",
		icon: icons.calc,
		submenu: () => ({
			title: "Calculate",
			items: [
				{ label: "None", checked: !col.calc, run: () => setColumn(view, tablePos, c, { ...col, calc: undefined }) },
				...calcGroups(col.type).flatMap((g) => [
					{ rule: true, label: g.label },
					...g.items.map((k) => ({ label: k.label, keys: k.help, checked: col.calc === k.id, run: () => setColumn(view, tablePos, c, { ...col, calc: k.id }) })),
				]),
			],
		}),
	});
	const recent = recentCurrencies();
	// Its sign beside its code ("₱ PHP"); a currency with no sign shows its code alone.
	const currencyItem = (code) => ({
		label: currencyName(code),
		end: [currencySymbol(code), code].filter(Boolean).join("  "),
		keys: `${code} ${currencySymbol(code)}`,
		checked: col.format === "currency" && col.currency === code,
		run: () => {
			rememberCurrency(code);
			setColumn(view, tablePos, c, { ...col, format: "currency", currency: code });
		},
	});
	if (col.type === "number") {
		items.push({
			label: "Number format",
			keys: "currency percent commas money",
			icon: icons.format,
			submenu: () => ({
				title: "Number format",
				items: [
					...NUMBER_FORMATS.filter((f) => f.id !== "currency").map((f) => ({
						label: f.label,
						checked: (col.format || "plain") === f.id,
						run: () => setColumn(view, tablePos, c, { ...col, format: f.id, currency: undefined }),
					})),
					// The two picked last first, then every currency (those two not again).
					...(recent.length ? [{ rule: true, label: "Recent" }, ...recent.map(currencyItem)] : []),
					{ rule: true, label: "Currency" },
					...currencies()
						.filter((code) => !recent.includes(code))
						.map(currencyItem),
				],
				search: "Search currencies…",
				wide: true,
			}),
		});
		items.push({
			label: "Decimal places",
			keys: "decimals digits places",
			icon: icons.decimals,
			submenu: () => ({
				title: "Decimal places",
				items: DECIMALS.map((d) => ({ label: d == null ? "Default (no limit)" : String(d), checked: (col.decimals ?? null) === d, run: () => setColumn(view, tablePos, c, { ...col, decimals: d ?? undefined }) })),
			}),
		});
	}
	return items;
}

/** Turn into smart table / plain table, and the smart table's Column icons switch. */
/** A switch on the table at tablePos: flips its `key` attribute. */
function tableSwitch(tablePos, key) {
	return (state, dispatch) => {
		const table = state.doc.nodeAt(tablePos);
		if (table && table.type === nodes.table) dispatch(state.tr.setNodeMarkup(tablePos, null, { ...table.attrs, [key]: !table.attrs[key] }));
		return true;
	};
}

/** Turn into smart table / plain table (the cell menu). */
export function tableItems(view, tablePos, icons) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return [];
	const smart = !!t.table.attrs.smart;
	return [{ label: smart ? "Turn into plain table" : "Turn into smart table", keys: "smart database typed columns", icon: icons.smart, run: () => toggleSmart(view, tablePos), divided: true }];
}

/** The column menu's switches for the whole table: Full width, and a smart table's Column icons. */
export function tableSwitches(view, tablePos, icons) {
	const t = tableAt(view.state.doc, tablePos);
	if (!t) return [];
	const items = [{ label: "Full width", keys: "wide stretch page expand size", icon: icons.full, toggle: !!t.table.attrs.full, run: tableSwitch(tablePos, "full"), divided: true }];
	if (t.table.attrs.smart) items.push({ label: "Column icons", keys: "icons header type", icon: TYPE_ICONS.text, toggle: t.table.attrs.icons, run: tableSwitch(tablePos, "icons") });
	return items;
}

// ── The plugin ────────────────────────────────────────────────────────────

export function smartTablePlugin() {
	let pickers = null;
	// The smart cell in use: a cursor in one, or one cell picked as a whole (cellPicked).
	const where = (state) => {
		const sel = state.selection;
		if (sel instanceof CellSelection) return sel.$anchorCell.pos === sel.$headCell.pos ? smartCellAt(state.doc, sel.$anchorCell.pos + 1) : null;
		return sel.empty ? smartCellAt(state.doc, sel.from) : null;
	};
	const isPicked = (w) => !!w && PICKED_TYPES.includes(w.col.type);
	const cellEl = (view, w) => {
		const t = tableAt(view.state.doc, w.tablePos);
		const dom = t && view.nodeDOM(cellRef(t, w.r, w.c).pos);
		return dom instanceof Element ? dom : null;
	};
	return new Plugin({
		key: smartKey,
		state: {
			init: (_, state) => ({ set: decorate(state), cursor: cursorCell(state) }),
			apply: (tr, prev, _old, state) => nextDecorations(tr, prev, state),
		},
		view(view) {
			pickers = new Pickers(view);
			hosts.set(view, pickers);
			return {
				destroy: () => {
					pickers.destroy();
					hosts.delete(view);
					pickers = null;
				},
			};
		},
		props: {
			decorations: (state) => smartKey.getState(state).set,
			handleKeyDown(view, e) {
				const w = where(view.state);
				if (!isPicked(w) || e.ctrlKey || e.metaKey || e.altKey) return false;
				const anchor = cellEl(view, w);
				if (!anchor) return false;
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					pickers.act(w, anchor, null);
					return true;
				}
				if (e.key === "Backspace" || e.key === "Delete") {
					e.preventDefault();
					setCell(view, w, "");
					return true;
				}
				if (e.key.length === 1) {
					e.preventDefault();
					if (w.col.type !== "checkbox") pickers.act(w, anchor, null, ["select", "multi", "date"].includes(w.col.type) ? e.key : "");
					return true;
				}
				return false;
			},
			// Words typed (or dictated) into a picked cell would hide behind its chips.
			handleTextInput: (view) => isPicked(where(view.state)),
			handleDOMEvents: {
				// A press anywhere in a cell that shows chips (not only on them) picks or edits it.
				mousedown(view, e) {
					if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest(".sm-widget")) return false;
					const td = e.target.closest("td.sm-cell--shown");
					if (!td || !view.dom.contains(td)) return false;
					const w = smartCellAt(view.state.doc, view.posAtDOM(td, 0));
					if (!w) return false;
					e.preventDefault();
					pickers.act(w, td, e);
					return true;
				},
			},
		},
	});
}
