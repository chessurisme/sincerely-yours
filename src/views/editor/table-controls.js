// Table controls for the body editor (body-editor.js), after Notion's:
//   - three handles on a table's lines: one on its top edge over the column
//     under the pointer (or the cursor's column), one on its left edge beside
//     that row, and one on the right edge of the cursor's cell or the
//     selected cells
//   - tapping a handle selects that row, column or those cells and opens a
//     menu for them: header row/column, color, insert, duplicate, clear,
//     delete; merge and unmerge for cells
//   - dragging the row or column handle moves it. A merged cell has to stay
//     whole: a row or column crossed by one can't move until it's unmerged,
//     and nothing can be dropped inside one
//   - a "+" bar past the right edge adds a column, one under the bottom edge
//     adds a row; each shows while the pointer is near that edge
//   - an outline around the cursor's cell or the selected cells
//   - each menu has a grab bar on top: dragging it slides the menu aside, so
//     the cells under it can be seen (handy on a phone, where the color list
//     covers the table)
//   - a right-click on a table opens the cell menu there; its Turn into smart
//     table, and a smart table's column items (Type, Number format…), come
//     from views/editor/smart-table.js; a plain table's columns can be aligned,
//     and any table sorted by a column
//
// The handles, bars and menus are `position: fixed` elements on <body>, like
// the other editor menus (menus.js); the outline is a decoration on the cells.
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import {
	addColumn,
	addRow,
	addRowBefore,
	CellSelection,
	deleteCellSelection,
	deleteColumn,
	deleteRow,
	deleteTable,
	isInTable,
	mergeCells,
	selectedRect,
	setCellAttr,
	splitCell,
	TableMap,
	toggleHeader,
} from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema, tableHeaders } from "../../models/markdown-schema.js";
import { TABLE_COLORS } from "../../utils/table-layout.js";
import { nextCellText } from "../../models/row-pattern.js";
import { closePopMenu, openPopMenu } from "../components/pop-menu.js";
import { toast } from "../components/sheet.js";
import { phone } from "../media-queries.js";
import { colItems, sortRows, tableItems, tableSwitches } from "./smart-table.js";

const PASTE_KEYS = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘V" : "Ctrl+V";

/**
 * The cell menu's Paste: what was copied goes into the picked cells, as Ctrl+V
 * would put it (a copied table fills the cells, Markdown is read as Markdown).
 * The browser asks once before it lets the page read what was copied.
 */
async function pasteClipboard(view) {
	let text = "";
	let html = "";
	try {
		if (navigator.clipboard?.read) {
			for (const item of await navigator.clipboard.read()) {
				if (!html && item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
				if (!text && item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
			}
		} else text = await navigator.clipboard.readText();
	} catch {
		try {
			text = await navigator.clipboard.readText();
		} catch {
			toast(`The browser kept what you copied to itself. Press ${PASTE_KEYS} to paste.`);
			return;
		}
	}
	if (!text && !html) {
		toast("There's nothing copied to paste.");
		return;
	}
	view.focus();
	// Sent as a real paste, so every paste rule (tables, Markdown, pictures' cells) has its say.
	const data = new DataTransfer();
	if (text) data.setData("text/plain", text);
	if (html) data.setData("text/html", html);
	const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
	if (event.clipboardData) view.dom.dispatchEvent(event);
	else if (html) view.pasteHTML(html);
	else view.pasteText(text);
}
import {
	alignCenterIcon,
	alignLeftIcon,
	alignRightIcon,
	arrowDownWideNarrowIcon,
	arrowUpNarrowWideIcon,
	decimalsArrowRightIcon,
	dollarSignIcon,
	sheetIcon,
	expandIcon,
	smileIcon,
	sigmaIcon,
	arrowDownIcon,
	arrowLeftIcon,
	arrowRightIcon,
	arrowUpIcon,
	checkIcon,
	chevronRightIcon,
	circleXIcon,
	clipboardPasteIcon,
	copyIcon,
	gripHorizontalIcon,
	gripVerticalIcon,
	paintRollerIcon,
	panelLeftIcon,
	panelTopIcon,
	pinIcon,
	tableCellsMergeIcon,
	tableCellsSplitIcon,
	trashIcon,
} from "../icons/lucide.js";

const { nodes } = schema;
const GAP = 6;
// The "+" under a table is this tall (styles/editor/table-controls.css: .pm-table-add--row).
const ROW_BAR_H = 20;
const DRAG_START = 4; // px the pointer travels before a press becomes a drag

/** Keeps a `width` × `height` box at (left, top) inside the window. */
function clampToWindow(left, top, width, height) {
	const vw = document.documentElement.clientWidth;
	const vh = document.documentElement.clientHeight;
	return { left: Math.min(Math.max(8, left), Math.max(8, vw - width - 8)), top: Math.min(Math.max(8, top), Math.max(8, vh - height - 8)) };
}

function el(tag, className, html) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (html != null) node.innerHTML = html;
	return node;
}

// ── The table under a position ────────────────────────────────────────────

/** The table at `tablePos`: { table, tableStart, map }, or null. */
function tableAt(doc, tablePos) {
	const table = tablePos != null && tablePos >= 0 && tablePos < doc.content.size ? doc.nodeAt(tablePos) : null;
	return table && table.type === nodes.table ? { table, tableStart: tablePos + 1, map: TableMap.get(table) } : null;
}

/** The cell's rect ({ top, left, bottom, right } in grid spots) and node at grid spot (r, c). */
function cellAt({ table, map }, r, c) {
	const pos = map.map[r * map.width + c];
	return { pos, node: table.nodeAt(pos), rect: map.findCell(pos) };
}

// ── Commands ──────────────────────────────────────────────────────────────

/** A selection of the whole of row (or column) `index`. */
function lineSelection(doc, tablePos, axis, index) {
	const { map, tableStart } = tableAt(doc, tablePos);
	const [a, b] = axis === "row" ? [index * map.width, index * map.width + map.width - 1] : [index, (map.height - 1) * map.width + index];
	const $a = doc.resolve(tableStart + map.map[a]);
	const $b = doc.resolve(tableStart + map.map[b]);
	return axis === "row" ? CellSelection.rowSelection($a, $b) : CellSelection.colSelection($a, $b);
}

/** Selects the cursor's cell when the cursor is in one, so cell commands cover it. */
function selectCells(state) {
	if (state.selection instanceof CellSelection || !isInTable(state)) return state.tr;
	const { map, tableStart, top, left } = selectedRect(state);
	return state.tr.setSelection(new CellSelection(state.doc.resolve(tableStart + map.map[top * map.width + left])));
}

// A copied header row or column stops being a header: there's one of each.
function asCopy(cell, keepHeader) {
	return cell.type === nodes.table_header && !keepHeader ? nodes.table_cell.create(cell.attrs, cell.content) : cell;
}

/** Copies the selected rows (a row selection) in below them. */
function duplicateRows(state, dispatch) {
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
function duplicateColumns(state, dispatch) {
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
function deleteRows(state, dispatch) {
	return deleteRow(state, dispatch) || deleteTable(state, dispatch);
}

function deleteColumns(state, dispatch) {
	return deleteColumn(state, dispatch) || deleteTable(state, dispatch);
}

/**
 * Why row (or column) `index` can't be moved to `gap` (the line before
 * row/column `gap`), or "" when it can. A merged cell has to stay whole.
 */
function moveProblem(t, axis, index, gap) {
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
function moveLine(state, tablePos, axis, index, gap) {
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
 * first column), so a colored row stays colored.
 */
function addColumnAt(state, tablePos, col) {
	const t = tableAt(state.doc, tablePos);
	if (!t) return null;
	const tr = state.tr;
	addColumn(tr, t, col);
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
function insertColumn(side) {
	return (state, dispatch) => {
		if (!isInTable(state)) return false;
		const rect = selectedRect(state);
		const tr = addColumnAt(state, rect.tableStart - 1, side < 0 ? rect.left : rect.right);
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
function insertRowBelow(state, dispatch) {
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

function addLineAtEnd(state, tablePos, axis) {
	const t = tableAt(state.doc, tablePos);
	if (!t) return null;
	const tr = state.tr;
	if (axis === "row") {
		addRow(tr, t, t.map.height);
		fillNewRow(tr, tablePos, t.map.height);
	} else return addColumnAt(state, tablePos, t.map.width);
	return tr;
}

// ── Outline decorations ───────────────────────────────────────────────────

const controlsKey = new PluginKey("tableControls");

// An outline around the selected cells, or the cursor's cell while the
// editor (or one of these menus) has focus.
function outline(state) {
	const shown = controlsKey.getState(state);
	if (!shown || !isInTable(state)) return DecorationSet.empty;
	const { map, tableStart, top, left, bottom, right } = selectedRect(state);
	const decos = [];
	for (const pos of map.cellsInRect({ top, left, bottom, right })) {
		const rect = map.findCell(pos);
		const edges = [rect.top === top && "t", rect.left === left && "l", rect.bottom === bottom && "b", rect.right === right && "r"].filter(Boolean);
		const cell = state.doc.nodeAt(tableStart + pos);
		decos.push(Decoration.node(tableStart + pos, tableStart + pos + cell.nodeSize, { class: ["cell-sel", ...edges.map((e) => `cell-sel--${e}`)].join(" ") }));
	}
	return DecorationSet.create(state.doc, decos);
}

// ── Controls ──────────────────────────────────────────────────────────────

const COLOR_NAMES = { gray: "Gray", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink" };
const canHover = () => window.matchMedia("(hover: hover)").matches;

class TableControls {
	constructor(view) {
		// So a finger's pick of cells (table-touch-select.js) can open the cells' menu.
		view.dom.tableControls = this;
		this.view = view;
		this.hover = null; // { tableEl, x, y } while the pointer is over a table
		this.overControls = false;
		this.menu = null; // { kind, tablePos, index } while a menu is open
		this.drag = null;

		this.colHandle = this.handle("pm-table-handle pm-table-handle--col", gripHorizontalIcon, "Column options", "col");
		this.rowHandle = this.handle("pm-table-handle pm-table-handle--row", gripVerticalIcon, "Row options", "row");
		this.cellHandle = this.handle("pm-table-handle pm-table-handle--cell", gripVerticalIcon, "Cell options", "cell");
		this.addCol = this.addBar("pm-table-add pm-table-add--col", "Add column", "col");
		this.addRow = this.addBar("pm-table-add pm-table-add--row", "Add row", "row");
		this.dropLine = el("div", "pm-table-drop");
		this.menuEl = el("div", "pm-table-menu");
		this.menuEl.setAttribute("role", "menu");
		this.colorEl = el("div", "pm-table-menu pm-table-menu--colors");
		this.colorEl.setAttribute("role", "menu");
		this.all = [this.colHandle, this.rowHandle, this.cellHandle, this.addCol, this.addRow, this.dropLine, this.menuEl, this.colorEl];
		for (const node of this.all) {
			node.hidden = true;
			document.body.append(node);
		}
		for (const node of [this.colHandle, this.rowHandle, this.cellHandle, this.addCol, this.addRow]) {
			node.addEventListener("pointerenter", () => (this.overControls = true));
			node.addEventListener("pointerleave", () => {
				this.overControls = false;
				this.schedule();
			});
		}

		this.onPointerMove = (e) => {
			if (e.pointerType === "touch" || this.drag) return;
			this.typing = false;
			const tableEl = e.target instanceof Element ? e.target.closest("table") : null;
			if (tableEl && view.dom.contains(tableEl)) this.hover = { tableEl, x: e.clientX, y: e.clientY };
			else if (this.hover && !this.overControls && !this.nearTable(e.clientX, e.clientY)) this.hover = null;
			this.schedule();
		};
		this.onPointerDown = (e) => {
			// The phone's sheet closes itself.
			if (!this.menu || this.menu.sheet) return;
			if (this.menuEl.contains(e.target) || this.colorEl.contains(e.target)) return;
			if ([this.colHandle, this.rowHandle, this.cellHandle].some((h) => h.contains(e.target))) return;
			// A press in the note: the editor has its focus back before the press
			// lands, or it would put the old selection back over the spot pressed.
			this.closeMenu(view.dom.contains(e.target));
		};
		// A right-click on a table: the cell menu, there (Turn into smart table is in it).
		this.onContext = (e) => {
			const tableEl = e.target instanceof Element ? e.target.closest("table") : null;
			if (!tableEl || !view.editable || !view.dom.contains(tableEl) || e.target.closest(".sm-tfoot")) return;
			const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
			if (!at) return;
			e.preventDefault();
			const $at = view.state.doc.resolve(at.inside >= 0 ? at.inside + 1 : at.pos);
			// Keep picked cells when the click is on one of them; otherwise the menu is for the cell clicked.
			const sel = view.state.selection;
			let inside = false;
			if (sel instanceof CellSelection) sel.forEachCell((_cell, pos) => (inside ||= at.pos > pos && at.pos < pos + _cell.nodeSize));
			if (!inside) view.dispatch(view.state.tr.setSelection(TextSelection.near($at)));
			if (!isInTable(view.state)) return;
			this.openCellMenu();
			if (this.menu) {
				this.menu.moved = { left: e.clientX, top: e.clientY };
				this.placeMenu();
			}
		};
		view.dom.addEventListener("contextmenu", this.onContext);
		// Escape closes an open menu, wherever focus is, and only the menu: not the Notepad too.
		this.onEscape = (e) => {
			if (e.key !== "Escape" || !this.menu) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			this.closeMenu();
		};
		window.addEventListener("keydown", this.onEscape, true);
		this.reposition = () => this.schedule();
		document.addEventListener("pointermove", this.onPointerMove, { passive: true });
		document.addEventListener("pointerdown", this.onPointerDown, true);
		window.addEventListener("scroll", this.reposition, true);
		window.addEventListener("resize", this.reposition);
	}

	/**
	 * A grab bar for the top of `panel`. Dragging it moves the panel; `moved`
	 * gets each new { left, top } so the panel can stay put afterwards.
	 */
	grip(panel, moved) {
		const g = el("div", "pm-table-menu__grip");
		g.title = "Drag to move";
		g.setAttribute("aria-hidden", "true");
		g.addEventListener("mousedown", (e) => e.preventDefault());
		g.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			g.setPointerCapture?.(e.pointerId);
			const box = panel.getBoundingClientRect();
			const dx = e.clientX - box.left;
			const dy = e.clientY - box.top;
			panel.classList.add("is-moving");
			const move = (ev) => {
				const at = clampToWindow(ev.clientX - dx, ev.clientY - dy, box.width, box.height);
				panel.style.left = `${Math.round(at.left)}px`;
				panel.style.top = `${Math.round(at.top)}px`;
				moved(at);
			};
			const end = () => {
				panel.classList.remove("is-moving");
				g.removeEventListener("pointermove", move);
				g.removeEventListener("pointerup", end);
				g.removeEventListener("pointercancel", end);
			};
			g.addEventListener("pointermove", move);
			g.addEventListener("pointerup", end);
			g.addEventListener("pointercancel", end);
		});
		return g;
	}

	handle(className, icon, label, kind) {
		const b = el("button", className, icon);
		b.type = "button";
		b.title = label;
		b.setAttribute("aria-label", label);
		b.setAttribute("aria-haspopup", "menu");
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("pointerdown", (e) => this.press(e, kind));
		return b;
	}

	addBar(className, label, axis) {
		const b = el("button", className, '<span aria-hidden="true">+</span>');
		b.type = "button";
		b.title = label;
		b.setAttribute("aria-label", label);
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", () => {
			const target = this.target;
			if (!target) return;
			const tr = addLineAtEnd(this.view.state, target.tablePos, axis);
			if (tr) this.view.dispatch(tr);
			this.view.focus();
		});
		return b;
	}

	// While the pointer is just past a table's right or bottom edge (where
	// the "+" bars are), it still counts as over the table.
	nearTable(x, y) {
		const box = this.lastBox;
		return !!box && x >= box.left - 24 && x <= box.right + 40 && y >= box.top - 24 && y <= box.bottom + 40;
	}

	/**
	 * After each change of the editor. Typing in a table hides the handles
	 * until the pointer moves, or the cursor moves without typing: measuring
	 * every row and column on each key laid the page out again each time.
	 */
	changed(view, prev) {
		if (prev && view.state.doc !== prev.doc && !this.menu && !this.drag) {
			this.typing = true;
			this.hide();
			return;
		}
		if (this.typing && prev && view.state.selection.eq(prev.selection)) return;
		this.typing = false;
		this.schedule();
	}

	schedule() {
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = 0;
			this.update();
		});
	}

	hide() {
		for (const node of [this.colHandle, this.rowHandle, this.cellHandle, this.addCol, this.addRow]) node.hidden = true;
		this.lastBox = null;
	}

	// The table position of a <table> in the editor.
	tablePosOf(tableEl) {
		let found = null;
		this.view.state.doc.descendants((node, pos) => {
			if (found != null) return false;
			if (node.type === nodes.table) {
				const dom = this.view.nodeDOM(pos);
				if (dom === tableEl || (dom instanceof Element && dom.contains(tableEl))) found = pos;
				return false;
			}
			return node.isBlock && !node.isTextblock;
		});
		return found;
	}

	/** Where each row and column of the table sits on screen. */
	measure(tablePos) {
		const { view } = this;
		const t = tableAt(view.state.doc, tablePos);
		// The table itself, inside the box that scrolls it (smart-table.js: TableView).
		const holder = t && view.nodeDOM(tablePos);
		const tableEl = holder instanceof Element ? (holder.tagName === "TABLE" ? holder : holder.querySelector("table")) : null;
		if (!t || !(tableEl instanceof HTMLElement)) return null;
		const { map, table, tableStart } = t;
		const box = tableEl.getBoundingClientRect();
		const rows = [];
		table.forEach((_row, offset) => {
			const tr = view.nodeDOM(tableStart + offset);
			const r = tr instanceof HTMLElement ? tr.getBoundingClientRect() : null;
			rows.push(r ? { start: r.top, end: r.bottom } : null);
		});
		// A column's edges come from a cell one column wide; where every cell
		// in it is merged, from a share of a merged cell.
		const cols = Array(map.width).fill(null);
		const seen = new Set();
		const cells = [];
		for (const pos of map.map) {
			if (seen.has(pos)) continue;
			seen.add(pos);
			cells.push({ pos, rect: map.findCell(pos) });
		}
		cells.sort((a, b) => a.rect.right - a.rect.left - (b.rect.right - b.rect.left));
		for (const { pos, rect } of cells) {
			const span = rect.right - rect.left;
			if (cols.slice(rect.left, rect.right).every(Boolean)) continue;
			const dom = view.nodeDOM(tableStart + pos);
			if (!(dom instanceof HTMLElement)) continue;
			const r = dom.getBoundingClientRect();
			for (let x = rect.left; x < rect.right; x++) {
				if (!cols[x]) cols[x] = { start: r.left + ((x - rect.left) * r.width) / span, end: r.left + ((x - rect.left + 1) * r.width) / span };
			}
		}
		if (rows.some((r) => !r) || cols.some((c) => !c)) return null;
		return { ...t, tablePos, tableEl, box, rows, cols };
	}

	// What the controls are for: the pointer's table and row/column, else
	// the cursor's, else nothing.
	resolveTarget() {
		const { view } = this;
		const { state } = view;
		if (this.menu) return { ...this.menu.target };
		if (this.drag) return { ...this.drag.target };
		const focused = view.hasFocus() && isInTable(state);
		let sel = null;
		if (focused) {
			const rect = selectedRect(state);
			sel = { tablePos: rect.tableStart - 1, rect: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right } };
		}
		if (this.hover && this.hover.tableEl.isConnected) {
			const tablePos = this.tablePosOf(this.hover.tableEl);
			if (tablePos != null) {
				const m = this.measure(tablePos);
				if (m) {
					const pick = (lines, v) => {
						const i = lines.findIndex((l) => v >= l.start && v < l.end);
						return i >= 0 ? i : v < lines[0].start ? 0 : lines.length - 1;
					};
					const row = pick(m.rows, this.hover.y);
					const col = pick(m.cols, this.hover.x);
					return { tablePos, row, col, sel: sel && sel.tablePos === tablePos ? sel.rect : null, m };
				}
			}
		}
		if (sel) return { tablePos: sel.tablePos, row: sel.rect.top, col: sel.rect.left, sel: sel.rect };
		return null;
	}

	update() {
		const { view } = this;
		if (view.isDestroyed) return;
		if (!view.editable) {
			this.hide();
			return;
		}
		if (this.typing) {
			this.hide();
			return;
		}
		const target = this.resolveTarget();
		this.target = target;
		const m = target && (target.m || this.measure(target.tablePos));
		if (!m || target.row >= m.rows.length || target.col >= m.cols.length) {
			this.hide();
			return;
		}
		this.lastBox = m.box;
		// Only within what the note's scrolling box shows.
		const clip = visibleArea(m.tableEl);
		const at = (node, x, y) => {
			const inside = x >= clip.left - 2 && x <= clip.right + 2 && y >= clip.top - 2 && y <= clip.bottom + 2;
			node.hidden = !inside;
			if (!inside) return;
			const { width, height } = node.getBoundingClientRect();
			node.style.left = `${Math.round(x - width / 2)}px`;
			node.style.top = `${Math.round(y - height / 2)}px`;
		};
		const col = m.cols[target.col];
		const row = m.rows[target.row];
		const menuKind = this.menu?.kind;
		this.colHandle.classList.toggle("is-active", menuKind === "col" || this.drag?.axis === "col");
		this.rowHandle.classList.toggle("is-active", menuKind === "row" || this.drag?.axis === "row");
		this.cellHandle.classList.toggle("is-active", menuKind === "cell");
		at(this.colHandle, (col.start + col.end) / 2, m.box.top);
		at(this.rowHandle, m.box.left, (row.start + row.end) / 2);
		const sel = target.sel;
		if (sel && !this.drag && menuKind !== "row" && menuKind !== "col") {
			const top = m.rows[sel.top].start;
			const bottom = m.rows[sel.bottom - 1].end;
			// Just inside the cell: the 5px on each side of its edge is where a column is dragged wider.
			at(this.cellHandle, m.cols[sel.right - 1].end - 16, (top + bottom) / 2);
		} else this.cellHandle.hidden = true;

		// The "+" bars, while the pointer is at the last column or row.
		const hovering = !!this.hover && !this.menu && !this.drag;
		const showCol = hovering && target.col === m.cols.length - 1;
		const showRow = hovering && target.row === m.rows.length - 1;
		this.addCol.hidden = !showCol;
		this.addRow.hidden = !showRow;
		// Cut to what the note's scrolling box shows, like the handles: scrolled under the
		// toolbar, a bar would be drawn over it (they are fixed, above the page). Measured past the
		// table's own sideways scroll box, which the bars sit just outside of.
		const room = showCol || showRow ? visibleArea(m.tableEl.closest(".tableWrapper")?.parentElement || m.tableEl) : clip;
		if (showCol) {
			const top = Math.max(m.box.top, room.top);
			const bottom = Math.min(m.box.bottom, room.bottom);
			this.addCol.hidden = bottom - top < 16;
			Object.assign(this.addCol.style, { left: `${Math.round(m.box.right + GAP)}px`, top: `${Math.round(top)}px`, height: `${Math.round(bottom - top)}px` });
		}
		if (showRow) {
			const y = m.box.bottom + GAP;
			const left = Math.max(m.box.left, room.left);
			const right = Math.min(m.box.right, room.right);
			this.addRow.hidden = y < room.top || y + ROW_BAR_H > room.bottom || right - left < 16;
			Object.assign(this.addRow.style, { left: `${Math.round(left)}px`, top: `${Math.round(y)}px`, width: `${Math.round(right - left)}px` });
		}
		if (this.menu && !this.menu.sheet) this.placeMenu();
	}

	// ── Press and drag ────────────────────────────────────────────────────

	press(e, kind) {
		if (e.button !== 0 || !this.target) return;
		const target = { ...this.target };
		delete target.m;
		const start = { x: e.clientX, y: e.clientY };
		const handle = e.currentTarget;
		handle.setPointerCapture?.(e.pointerId);
		let dragging = false;
		const move = (ev) => {
			if (kind === "cell") return;
			if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_START) return;
			if (!dragging) {
				dragging = true;
				this.closeMenu(false);
				this.drag = { axis: kind, target, index: kind === "row" ? target.row : target.col, gap: null };
				const t = tableAt(this.view.state.doc, target.tablePos);
				const problem = t ? moveProblem(t, kind, this.drag.index, -1) : "";
				if (problem) {
					toast(problem);
					this.drag.blocked = true;
				}
				document.documentElement.classList.add("is-dragging-table");
			}
			this.dragTo(ev.clientX, ev.clientY);
		};
		const up = (ev) => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
			handle.removeEventListener("pointercancel", up);
			if (dragging) this.drop(ev.type === "pointerup");
			else if (ev.type === "pointerup") {
				// A finger's tap is followed by a click where it lifted. A long menu
				// that opens over that spot (on a phone) would take it as a pick.
				if (ev.pointerType !== "mouse") swallowNextClick();
				this.openMenu(kind, target);
			}
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
		handle.addEventListener("pointercancel", up);
	}

	dragTo(x, y) {
		const { drag } = this;
		const m = this.measure(drag.target.tablePos);
		if (!m || drag.blocked) return;
		const lines = drag.axis === "row" ? m.rows : m.cols;
		const v = drag.axis === "row" ? y : x;
		// The nearest line between rows (or columns), the edges included.
		let gap = 0;
		let best = Infinity;
		for (let i = 0; i <= lines.length; i++) {
			const edge = i < lines.length ? lines[i].start : lines[lines.length - 1].end;
			if (Math.abs(edge - v) < best) {
				best = Math.abs(edge - v);
				gap = i;
			}
		}
		drag.gap = gap;
		const still = gap === drag.index || gap === drag.index + 1;
		const problem = still ? "" : moveProblem(m, drag.axis, drag.index, gap);
		this.dropLine.hidden = still;
		this.dropLine.classList.toggle("is-blocked", !!problem);
		const edge = gap < lines.length ? lines[gap].start : lines[lines.length - 1].end;
		if (drag.axis === "row") Object.assign(this.dropLine.style, { left: `${m.box.left}px`, top: `${edge - 1.5}px`, width: `${m.box.width}px`, height: "3px" });
		else Object.assign(this.dropLine.style, { left: `${edge - 1.5}px`, top: `${m.box.top}px`, width: "3px", height: `${m.box.height}px` });
	}

	drop(commit) {
		const { drag } = this;
		this.drag = null;
		this.dropLine.hidden = true;
		document.documentElement.classList.remove("is-dragging-table");
		if (!commit || drag.blocked || drag.gap == null) return this.schedule();
		const t = tableAt(this.view.state.doc, drag.target.tablePos);
		const problem = t && drag.gap !== drag.index && drag.gap !== drag.index + 1 ? moveProblem(t, drag.axis, drag.index, drag.gap) : "";
		if (problem) toast(problem);
		const tr = problem ? null : moveLine(this.view.state, drag.target.tablePos, drag.axis, drag.index, drag.gap);
		if (tr) this.view.dispatch(tr.scrollIntoView());
		this.view.focus();
		this.schedule();
	}

	// ── Menus ─────────────────────────────────────────────────────────────

	run(command) {
		const { view } = this;
		command(view.state, view.dispatch);
		this.closeMenu();
	}

	items(kind) {
		const { state } = this.view;
		const t = tableAt(state.doc, this.menu.target.tablePos);
		const { headerRow, headerCol } = t ? tableHeaders(t.table) : {};
		const setPin = (key) => (s, dispatch) => {
			const at = this.menu.target.tablePos;
			const table = s.doc.nodeAt(at);
			if (table && table.type === nodes.table) dispatch(s.tr.setNodeMarkup(at, null, { ...table.attrs, [key]: !table.attrs[key] }));
			return true;
		};
		const color = { label: "Color", icon: paintRollerIcon, submenu: () => this.colorSub() };
		// Where the words sit in the picked cells, a whole row or column, or one cell.
		const align = { label: "Align", keys: "left center right alignment", icon: alignLeftIcon, submenu: () => this.alignSub() };
		const { tablePos, row: rowAt, col: colAt } = this.menu.target;
		const smart = !!t?.table.attrs.smart;
		const smartIcons = { format: dollarSignIcon, decimals: decimalsArrowRightIcon, smart: sheetIcon, calc: sigmaIcon, full: expandIcon, icon: smileIcon };
		if (kind === "row") {
			// A smart table names its columns in its header row: it stays, on top.
			const head = smart && rowAt === 0;
			return [
				...(smart ? [] : [{ label: "Header row", icon: panelTopIcon, toggle: headerRow, run: toggleHeader("row") }]),
				...(headerRow ? [{ label: "Pin header row", keys: "sticky freeze", icon: pinIcon, toggle: !!t.table.attrs.pinRow, run: setPin("pinRow") }] : []),
				color,
				align,
				...(head ? [] : [{ label: "Insert above", keys: "add new row", icon: arrowUpIcon, run: addRowBefore }]),
				{ label: "Insert below", keys: "add new row", icon: arrowDownIcon, run: insertRowBelow },
				{ label: "Duplicate", keys: "copy", icon: copyIcon, shortcut: "Ctrl+D", run: duplicateRows },
				{ label: "Clear contents", keys: "empty erase", icon: circleXIcon, run: deleteCellSelection },
				...(head ? [] : [{ label: "Delete", keys: "remove row", icon: trashIcon, danger: true, run: deleteRows, divided: true }]),
			];
		}
		if (kind === "col") {
			return [
				...colItems(this.view, tablePos, colAt, smartIcons),

				{ label: "Sort ascending", keys: "order a-z 1-9 up", icon: arrowUpNarrowWideIcon, run: () => sortRows(this.view, tablePos, colAt, 1) },
				{ label: "Sort descending", keys: "order z-a 9-1 down", icon: arrowDownWideNarrowIcon, run: () => sortRows(this.view, tablePos, colAt, -1) },
				...tableSwitches(this.view, tablePos, smartIcons),
				{ label: "Header column", icon: panelLeftIcon, toggle: headerCol, run: toggleHeader("column") },
				...(headerCol ? [{ label: "Pin header column", keys: "sticky freeze", icon: pinIcon, toggle: !!t.table.attrs.pinCol, run: setPin("pinCol") }] : []),
				color,
				align,
				{ label: "Insert left", keys: "add new column", icon: arrowLeftIcon, run: insertColumn(-1) },
				{ label: "Insert right", keys: "add new column", icon: arrowRightIcon, run: insertColumn(1) },
				{ label: "Duplicate", keys: "copy", icon: copyIcon, shortcut: "Ctrl+D", run: duplicateColumns },
				{ label: "Clear contents", keys: "empty erase", icon: circleXIcon, run: deleteCellSelection },
				{ label: "Delete", keys: "remove column", icon: trashIcon, danger: true, run: deleteColumns, divided: true },
			];
		}
		const items = [color, align];
		if (!smart && mergeCells(state)) items.push({ label: "Merge cells", icon: tableCellsMergeIcon, run: mergeCells });
		if (splitCell(state)) items.push({ label: "Unmerge cells", keys: "split", icon: tableCellsSplitIcon, run: splitCell });
		const view = this.view;
		items.push(
			...tableItems(this.view, tablePos, smartIcons),
			{ label: "Paste", keys: "clipboard insert", icon: clipboardPasteIcon, shortcut: PASTE_KEYS, run: () => void pasteClipboard(view), divided: true },
			{ label: "Clear contents", keys: "empty erase", icon: circleXIcon, run: deleteCellSelection },
		);
		// Every delete together at the end, under one line, so none is met by surprise
		// among the other actions: the picked rows (a smart table's header row stays),
		// the picked columns, then the table.
		const sel = this.menu.target.sel;
		const rows = sel ? sel.bottom - sel.top : 1;
		const cols = sel ? sel.right - sel.left : 1;
		const deletes = [];
		if (!(smart && rowAt === 0)) deletes.push({ label: rows > 1 ? "Delete rows" : "Delete row", keys: "remove row", icon: trashIcon, danger: true, run: deleteRows });
		deletes.push({ label: cols > 1 ? "Delete columns" : "Delete column", keys: "remove column", icon: trashIcon, danger: true, run: deleteColumns });
		deletes.push({ label: "Delete table", keys: "remove", icon: trashIcon, danger: true, run: deleteTable });
		deletes[0].divided = true;
		items.push(...deletes);
		return items;
	}

	/** Opens the menu for the selected cells (after picking them with a finger). */
	openCellMenu() {
		const { state } = this.view;
		if (!isInTable(state)) return;
		// From the picked cells themselves: the editor may not have focus after a touch.
		const rect = selectedRect(state);
		const sel = { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right };
		const target = { tablePos: rect.tableStart - 1, row: rect.top, col: rect.left, sel };
		this.hover = null;
		this.target = target;
		this.openMenu("cell", target);
	}

	openMenu(kind, target) {
		if (this.menu?.sheet) closePopMenu();
		const { view } = this;
		const { state } = view;
		const tr = kind === "cell" ? selectCells(state) : state.tr.setSelection(lineSelection(state.doc, target.tablePos, kind, kind === "row" ? target.row : target.col));
		this.menu = { kind, target, query: "", index: 0, keyed: false };
		view.dispatch(tr.setMeta(controlsKey, true));
		if (phone.matches) return this.openSheet();
		this.renderMenu();
		this.update();
		// The search box, as in Notion; on a phone it would pull up the keyboard.
		if (this.search && canHover()) this.search.focus();
	}

	/**
	 * On a phone the same rows are the sheet from the bottom, as every menu is there
	 * (views/components/menu-sheet.js); a ▸ row's list opens inside it.
	 */
	openSheet() {
		const { menu } = this;
		menu.sheet = true;
		const picks = new Map();
		const row = (item, id, more) => {
			picks.set(id, item);
			return { id, label: item.label, keys: item.keys, svg: item.icon, danger: item.danger, ...more };
		};
		const items = this.items(menu.kind).flatMap((item, i) => {
			const lines = item.divided ? ["-"] : [];
			if (!item.submenu) return [...lines, row(item, `${i}`, item.toggle != null ? { checked: !!item.toggle } : {})];
			const sub = item.submenu();
			const inside = sub.items.flatMap((it, j) => (it.rule ? ["-", { head: it.label }] : [row(it, `${i}.${j}`, { checked: !!it.checked, value: it.end })]));
			return [...lines, row(item, `${i}`, { sub: inside, search: sub.search })];
		});
		this.update();
		openPopMenu({
			items,
			label: { row: "Row", col: "Column", cell: "Cell" }[menu.kind],
			onClose: () => this.menu === menu && this.closeMenu(),
			onPick: (id) => {
				// Its action reads which table, row and column the menu was for.
				this.menu = menu;
				const item = picks.get(id);
				const act = item.command || item.run;
				if (item.command || !id.includes(".")) this.run(act);
				else {
					act();
					this.closeMenu();
				}
			},
		});
	}

	closeMenu(refocus = true) {
		if (!this.menu) return;
		this.menu = null;
		this.menuEl.hidden = true;
		this.colorEl.hidden = true;
		this.search = null;
		if (refocus) this.view.focus();
		const { view } = this;
		if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(controlsKey, view.hasFocus()));
		this.schedule();
	}

	renderMenu() {
		const { menu } = this;
		const all = this.items(menu.kind);
		const q = menu.query.trim().toLowerCase();
		const shown = q ? all.filter((it) => `${it.label} ${it.keys || ""}`.toLowerCase().includes(q)) : all;
		menu.index = Math.min(menu.index, Math.max(0, shown.length - 1));
		menu.shown = shown;
		this.menuEl.replaceChildren(this.grip(this.menuEl, (at) => (menu.moved = at)));
		if (menu.kind !== "cell") {
			if (!this.search) {
				this.search = el("input", "pm-table-menu__search");
				this.search.type = "search";
				this.search.placeholder = "Search actions…";
				this.search.setAttribute("aria-label", "Search actions");
				this.search.addEventListener("input", () => {
					menu.query = this.search.value;
					menu.index = 0;
					this.renderMenu();
				});
				this.search.addEventListener("keydown", (e) => this.menuKey(e));
			}
			this.menuEl.append(this.search);
		}
		shown.forEach((item, i) => {
			if (item.divided) this.menuEl.append(el("div", "pm-table-menu__rule"));
			const row = el("button", "pm-table-menu__item", `${item.icon}<span>${item.label}</span>`);
			row.type = "button";
			row.setAttribute("role", item.toggle != null ? "menuitemcheckbox" : "menuitem");
			if (item.toggle != null) {
				row.setAttribute("aria-checked", String(item.toggle));
				row.append(el("span", `pm-table-menu__switch${item.toggle ? " is-on" : ""}`));
			} else if (item.submenu) row.insertAdjacentHTML("beforeend", `<span class="pm-table-menu__end">${chevronRightIcon}</span>`);
			else if (item.shortcut) row.append(el("span", "pm-table-menu__end pm-table-menu__key", item.shortcut));
			row.classList.toggle("is-danger", !!item.danger);
			row.classList.toggle("is-current", i === menu.index && (!!q || menu.keyed));
			if (item.submenu) row.setAttribute("aria-haspopup", "menu");
			row.addEventListener("mousedown", (e) => e.preventDefault());
			row.addEventListener("click", () => this.choose(item, row));
			if (item.submenu) row.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && this.openSub(row, item));
			else row.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && (this.colorEl.hidden = true));
			this.menuEl.append(row);
		});
		if (!shown.length) this.menuEl.append(el("div", "pm-table-menu__empty", "No actions"));
		this.menuEl.hidden = false;
	}

	menuKey(e) {
		const { menu } = this;
		if (!menu) return;
		const count = menu.shown.length;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (count) menu.index = menu.keyed || menu.query.trim() ? (menu.index + (e.key === "ArrowDown" ? 1 : -1) + count) % count : e.key === "ArrowDown" ? 0 : count - 1;
			menu.keyed = true;
			this.renderMenu();
			this.search.focus();
		} else if (e.key === "Enter") {
			e.preventDefault();
			const item = menu.shown[menu.index];
			if (item) this.choose(item, this.menuEl.querySelectorAll(".pm-table-menu__item")[menu.index]);
		} else if (e.key === "Escape") {
			e.preventDefault();
			this.closeMenu();
		} else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
			e.preventDefault();
			this.run(menu.kind === "row" ? duplicateRows : duplicateColumns);
		}
	}

	choose(item, row) {
		if (item.submenu) return this.openSub(row, item);
		if (item.toggle != null) {
			// A switch flips in place; the menu stays open.
			item.run(this.view.state, this.view.dispatch);
			this.renderMenu();
			return;
		}
		this.run(item.run);
	}

	/** The Color list: the selected cells' background. */
	colorSub() {
		const { state } = this.view;
		const current = new Set();
		if (state.selection instanceof CellSelection) state.selection.forEachCell((cell) => current.add(cell.attrs.background || null));
		const only = current.size === 1 ? [...current][0] : undefined;
		return {
			title: "Background",
			items: [null, ...TABLE_COLORS].map((name) => ({
				label: name ? COLOR_NAMES[name] : "Default",
				icon: `<span class="pm-table-swatch"${name ? ` data-color="${name}"` : ""}></span>`,
				checked: only === name,
				command: setCellAttr("background", name),
			})),
		};
	}

	/** A plain table column's alignment (kept as `:---:` in the Markdown). */
	alignSub() {
		const { state } = this.view;
		const current = new Set();
		if (state.selection instanceof CellSelection) state.selection.forEachCell((cell) => current.add(cell.attrs.align || "left"));
		const only = current.size === 1 ? [...current][0] : undefined;
		return {
			title: "Align",
			items: [
				["left", "Left", alignLeftIcon],
				["center", "Center", alignCenterIcon],
				["right", "Right", alignRightIcon],
			].map(([value, label, icon]) => ({ label, icon, checked: only === value, command: setCellAttr("align", value) })),
		};
	}

	/**
	 * A menu beside the row that opened it (or over the menu on a phone):
	 * `item.submenu()` gives { title, items: [{ label, end, icon, checked, command | run, rule }], search, wide }.
	 */
	openSub(row, item) {
		const sub = item.submenu();
		this.colorEl.classList.toggle("pm-table-menu--wide", !!sub.wide);
		const draw = (query) => {
			this.colorEl.replaceChildren(this.grip(this.colorEl, () => {}), el("div", "pm-table-menu__label", sub.title));
			if (sub.search) {
				const input = el("input", "pm-table-menu__search");
				input.type = "search";
				input.placeholder = sub.search;
				input.setAttribute("aria-label", sub.search);
				input.value = query;
				input.addEventListener("input", () => {
					draw(input.value);
					const again = this.colorEl.querySelector(".pm-table-menu__search");
					again.focus();
					again.setSelectionRange(again.value.length, again.value.length);
				});
				this.colorEl.append(input);
			}
			const q = query.trim().toLowerCase();
			for (const it of sub.items) {
				if (it.rule) {
					if (!q) this.colorEl.append(el("div", "pm-table-menu__rule"), el("div", "pm-table-menu__label", it.label));
					continue;
				}
				if (q && !`${it.label} ${it.keys || ""}`.toLowerCase().includes(q)) continue;
				const b = el("button", "pm-table-menu__item", it.icon || "");
				b.append(el("span", "pm-table-menu__text", it.label));
				if (it.end) b.append(el("span", "pm-table-menu__end pm-table-menu__key", it.end));
				b.type = "button";
				b.setAttribute("role", "menuitemradio");
				b.setAttribute("aria-checked", String(!!it.checked));
				if (it.checked) b.insertAdjacentHTML("beforeend", `<span class="pm-table-menu__end">${checkIcon}</span>`);
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					if (it.command) return this.run(it.command);
					it.run();
					this.closeMenu();
				});
				this.colorEl.append(b);
			}
		};
		draw("");
		this.colorEl.hidden = false;
		const r = row.getBoundingClientRect();
		const menu = this.menuEl.getBoundingClientRect();
		const { width, height } = this.colorEl.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		// Beside the menu, or over it where there's no room (a phone).
		let left = menu.right + 4;
		if (left + width > vw - 8) left = menu.left - width - 4;
		if (left < 8) left = Math.min(menu.left + 16, vw - width - 8);
		const top = Math.max(8, Math.min(r.top - 6, vh - height - 8));
		this.colorEl.style.left = `${Math.round(left)}px`;
		this.colorEl.style.top = `${Math.round(top)}px`;
	}

	placeMenu() {
		const { kind, moved } = this.menu;
		if (moved) {
			// Dragged aside by its grab bar: it stays there (inside the window).
			const { width, height } = this.menuEl.getBoundingClientRect();
			const at = clampToWindow(moved.left, moved.top, width, height);
			this.menuEl.style.left = `${Math.round(at.left)}px`;
			this.menuEl.style.top = `${Math.round(at.top)}px`;
			return;
		}
		const handle = kind === "row" ? this.rowHandle : kind === "col" ? this.colHandle : this.cellHandle;
		if (handle.hidden) return;
		const r = handle.getBoundingClientRect();
		const { width, height } = this.menuEl.getBoundingClientRect();
		const vw = document.documentElement.clientWidth;
		const vh = document.documentElement.clientHeight;
		let left = kind === "col" ? r.left : r.right + 4;
		let top = kind === "col" ? r.bottom + 4 : r.top;
		left = Math.min(Math.max(8, left), vw - width - 8);
		if (top + height > vh - 8) top = Math.max(8, (kind === "col" ? r.top - 4 : r.bottom) - height);
		this.menuEl.style.left = `${Math.round(left)}px`;
		this.menuEl.style.top = `${Math.round(top)}px`;
	}

	/** Ctrl+D on a selected row or column copies it in next to itself. */
	handleKey(e) {
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "d") {
			const { state, dispatch } = this.view;
			return duplicateRows(state, dispatch) || duplicateColumns(state, dispatch);
		}
		if (e.key === "Escape" && this.menu) {
			this.closeMenu();
			return true;
		}
		return false;
	}

	destroy() {
		cancelAnimationFrame(this.frame);
		document.removeEventListener("pointermove", this.onPointerMove);
		document.removeEventListener("pointerdown", this.onPointerDown, true);
		window.removeEventListener("scroll", this.reposition, true);
		window.removeEventListener("resize", this.reposition);
		this.view.dom.removeEventListener("contextmenu", this.onContext);
		window.removeEventListener("keydown", this.onEscape, true);
		document.documentElement.classList.remove("is-dragging-table");
		for (const node of this.all) node.remove();
	}
}

/** Ignores the next click, wherever it lands: only the one a tap makes right away (350 ms). */
function swallowNextClick() {
	const stop = (e) => {
		e.preventDefault();
		e.stopPropagation();
		done();
	};
	const done = () => {
		clearTimeout(timer);
		window.removeEventListener("click", stop, true);
	};
	const timer = setTimeout(done, 350);
	window.addEventListener("click", stop, true);
}

// The part of the screen `node` can show through its scrolling ancestors and
// itself (a wide table scrolls sideways in its own box).
function visibleArea(node) {
	let area = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
	for (let p = node; p && p !== document.body; p = p.parentElement) {
		const style = getComputedStyle(p);
		if (style.overflowX === "visible" && style.overflowY === "visible") continue;
		const r = p.getBoundingClientRect();
		area = { left: Math.max(area.left, r.left), top: Math.max(area.top, r.top), right: Math.min(area.right, r.right), bottom: Math.min(area.bottom, r.bottom) };
	}
	return area;
}

export function tableControlsPlugin() {
	let controls = null;
	// Focus changes don't produce a transaction: record them as one so the
	// outline shows only while the editor (or a table menu) has focus.
	const focusChanged = (view) => {
		setTimeout(() => {
			if (view.isDestroyed) return;
			const shown = view.hasFocus() || !!controls?.menu;
			if (shown !== controlsKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(controlsKey, shown));
			controls?.schedule();
		}, 0);
	};
	return new Plugin({
		key: controlsKey,
		state: {
			init: () => false,
			apply: (tr, shown) => tr.getMeta(controlsKey) ?? shown,
		},
		view(view) {
			controls = new TableControls(view);
			return {
				update: (v, prev) => controls.changed(v, prev),
				destroy: () => {
					controls.destroy();
					controls = null;
				},
			};
		},
		props: {
			decorations: outline,
			handleKeyDown: (_view, event) => !!controls?.handleKey(event),
			handleDOMEvents: { focus: focusChanged, blur: focusChanged },
		},
	});
}
