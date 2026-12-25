// Table controls for the body editor (body-editor.js), after Notion's: handles, "+"
// bars and menus. A row or column crossed by a merged cell can't move: the cell must
// stay whole. What each one does: docs/wiki/smart-tables.md.
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { CellSelection, isInTable, selectedRect } from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closePopMenu, openPopMenu } from "../components/pop-menu.js";
import { toast } from "../components/sheet.js";
import { phone } from "../media-queries.js";
import { tableAt } from "./smart-table-cells.js";
import { checkIcon, chevronRightIcon, ellipsisVerticalIcon, gripHorizontalIcon, gripVerticalIcon } from "../icons/lucide.js";
import { addLinesAtEnd, duplicateColumns, duplicateRows, lineSelection, moveLine, moveProblem, nodes, selectCells } from "./table-edits.js";
import { menuItems } from "./table-menu-items.js";
import { spanOf } from "./table-span-select.js";
import { CELL_MIN } from "./smart-table-view.js";
import { holdWidths } from "./table-widths.js";

const GAP = 6;
// The "+" under a table is this tall (styles/editor/table-controls.css: .pm-table-add--row).
const COL_BAR_W = 20;
const ROW_BAR_H = 20;
const DRAG_START = 4; // px the pointer travels before a press becomes a drag
const EDGE_NEAR = 10; // px inside the table's edge that already count as going to its "+" bar
const MAX_ADDED = 50;
const TYPING_PAUSE_MS = 700;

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

const controlsKey = new PluginKey("tableControls");

// An outline around the selected cells, or the cursor's cell while the
// editor (or one of these menus) has focus.
function outline(state) {
	const shown = controlsKey.getState(state);
	if (!shown || !isInTable(state) || spanOf(state)) return DecorationSet.empty;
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
		this.adding = null; // { axis, count } while a "+" bar is dragged
		this.touch = !canHover(); // the last pointer was a finger, which can't point at an edge
		this.picked = null; // { kind, target, selection }: the row, column or cells last picked by a handle

		this.colHandle = this.handle("pm-table-handle pm-table-handle--col", gripHorizontalIcon, "Column options", "col");
		this.rowHandle = this.handle("pm-table-handle pm-table-handle--row", gripVerticalIcon, "Row options", "row");
		this.cellHandle = this.handle("pm-table-handle pm-table-handle--cell", ellipsisVerticalIcon, "Cell options", "cell");
		this.addCol = this.addBar("pm-table-add pm-table-add--col", "Add column", "col");
		this.addRow = this.addBar("pm-table-add pm-table-add--row", "Add row", "row");
		this.dropLine = el("div", "pm-table-drop");
		this.ghost = el("div", "pm-table-ghost");
		this.menuEl = el("div", "pm-table-menu");
		this.menuEl.setAttribute("role", "menu");
		this.colorEl = el("div", "pm-table-menu pm-table-menu--colors");
		this.colorEl.setAttribute("role", "menu");
		this.all = [this.colHandle, this.rowHandle, this.cellHandle, this.addCol, this.addRow, this.dropLine, this.ghost, this.menuEl, this.colorEl];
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
			if (e.pointerType === "touch" || this.drag || this.adding) return;
			this.touch = false;
			this.typing = false;
			const tableEl = e.target instanceof Element ? e.target.closest("table") : null;
			if (tableEl && view.dom.contains(tableEl)) this.hover = { tableEl, x: e.clientX, y: e.clientY };
			else if (this.hover && !this.overControls) this.hover = this.nearTable(e.clientX, e.clientY) ? { ...this.hover, x: e.clientX, y: e.clientY } : null;
			this.schedule();
		};
		this.onPointerDown = (e) => {
			this.touch = e.pointerType === "touch";
			if (this.touch) this.hover = null;
			// The phone's sheet closes itself.
			if (!this.menu || this.menu.sheet) return;
			if (this.menuEl.contains(e.target) || this.colorEl.contains(e.target)) return;
			if ([this.colHandle, this.rowHandle, this.cellHandle].some((h) => h.contains(e.target))) return;
			// A press in the note: the editor has its focus back before the press
			// lands, or it would put the old selection back over the spot pressed.
			this.closeMenu(view.dom.contains(e.target));
		};
		// A right-click on a table: the cell menu, there (Convert to smart is in it).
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
		b.addEventListener("pointerdown", (e) => this.pressAdd(e, axis));
		// A drag has added its own lines; a click (or Enter) adds one.
		b.addEventListener("click", () => {
			if (!this.justDragged) this.addLines(axis, 1);
			this.justDragged = false;
		});
		return b;
	}

	addLines(axis, count) {
		const { view, target } = this;
		if (target && count > 0) {
			// The table grows past its edge, as drawn: the columns there stay as wide as they are.
			if (axis === "col" && view.state.doc.nodeAt(target.tablePos)?.attrs.fill) holdWidths(view, target.tablePos);
			const tr = addLinesAtEnd(view.state, target.tablePos, axis, count);
			if (tr) view.dispatch(tr);
			// A table wider than the screen shows its new end, with the bar to add more.
			const box = view.nodeDOM(target.tablePos);
			if (tr && axis === "col" && box instanceof Element) box.scrollLeft = box.scrollWidth;
		}
		view.focus();
		if (!this.touch) return;
		// A finger moves no pointer to bring the bars back.
		this.typing = false;
		this.schedule();
	}

	/** Dragging a "+" bar away from the table: the rows or columns it will add are drawn as it goes. */
	pressAdd(e, axis) {
		this.justDragged = false;
		if (e.button !== 0 || !this.target) return;
		const m = this.measure(this.target.tablePos);
		if (!m) return;
		const bar = e.currentTarget;
		bar.setPointerCapture?.(e.pointerId);
		const isCol = axis === "col";
		const from = isCol ? e.clientX : e.clientY;
		const step = isCol ? CELL_MIN : Math.max(24, m.rows.at(-1).end - m.rows.at(-1).start);
		// At the screen's edge there is no room to pull outward: pulling inward adds them too.
		const room = visibleArea(m.tableEl.closest(".tableWrapper")?.parentElement || m.tableEl);
		const tight = (isCol ? document.documentElement.clientWidth : room.bottom) - from < step;
		const move = (ev) => {
			const out = (isCol ? ev.clientX : ev.clientY) - from;
			const far = tight ? Math.abs(out) : out;
			if (!this.adding && Math.abs(far) < DRAG_START) return;
			// A line counts once a third of it is out.
			const count = Math.min(MAX_ADDED, Math.max(0, Math.floor(far / step + 0.67)));
			this.adding = { axis, count };
			document.documentElement.classList.add("is-adding-table", `is-adding-table--${axis}`);
			this.drawGhost(m, axis, count, step, tight && out < 0);
		};
		const end = (ev) => {
			bar.removeEventListener("pointermove", move);
			bar.removeEventListener("pointerup", end);
			bar.removeEventListener("pointercancel", end);
			const { adding } = this;
			if (!adding) return;
			this.adding = null;
			this.justDragged = true;
			this.overControls = false;
			this.ghost.hidden = true;
			document.documentElement.classList.remove("is-adding-table", "is-adding-table--col", "is-adding-table--row");
			if (ev.type === "pointerup") this.addLines(axis, adding.count);
			this.schedule();
		};
		bar.addEventListener("pointermove", move);
		bar.addEventListener("pointerup", end);
		bar.addEventListener("pointercancel", end);
	}

	drawGhost({ box }, axis, count, step, inward) {
		const { ghost } = this;
		ghost.hidden = !count;
		if (!count) return;
		const isCol = axis === "col";
		const size = count * step;
		ghost.className = `pm-table-ghost pm-table-ghost--${axis}`;
		ghost.style.setProperty("--step", `${step}px`);
		ghost.dataset.label = `+${count} ${isCol ? "column" : "row"}${count === 1 ? "" : "s"}`;
		Object.assign(ghost.style, {
			left: `${isCol ? box.right - (inward ? size : 0) : box.left}px`,
			top: `${isCol ? box.top : box.bottom - (inward ? size : 0)}px`,
			width: `${isCol ? size : box.width}px`,
			height: `${isCol ? box.height : size}px`,
		});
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
			// No pointer moves after a finger's typing: a pause brings them back.
			clearTimeout(this.pause);
			if (this.touch) this.pause = setTimeout(() => ((this.typing = false), this.schedule()), TYPING_PAUSE_MS);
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
		// The table itself, inside the box that scrolls it (smart-table-view.js: TableView).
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
		const { picked } = this;
		if (picked && !picked.selection.eq(state.selection)) this.picked = null;
		const focused = view.hasFocus() && isInTable(state) && !spanOf(state);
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
		if (this.adding) return;
		const target = this.resolveTarget();
		// A picked row or column keeps its handle, wherever the pointer goes.
		const { picked } = this;
		const line = target && picked?.target.tablePos === target.tablePos && picked.kind !== "cell" ? picked : null;
		if (line) target[line.kind] = line.target[line.kind];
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
		const active = (kind) => menuKind === kind || this.drag?.axis === kind || (!!picked && picked.kind === kind && picked.target.tablePos === target.tablePos);
		this.colHandle.classList.toggle("is-active", active("col"));
		this.rowHandle.classList.toggle("is-active", active("row"));
		this.cellHandle.classList.toggle("is-active", active("cell"));
		at(this.colHandle, (col.start + col.end) / 2, m.box.top);
		at(this.rowHandle, m.box.left, (row.start + row.end) / 2);
		const sel = target.sel;
		if (sel && !this.drag && !line && menuKind !== "row" && menuKind !== "col") {
			const top = m.rows[sel.top].start;
			const bottom = m.rows[sel.bottom - 1].end;
			at(this.cellHandle, m.cols[sel.right - 1].end, (top + bottom) / 2);
		} else this.cellHandle.hidden = true;

		// Each "+" bar, while the pointer is at or just past its edge; under a finger, while the cursor is in the table.
		const hovering = !!this.hover && !this.menu && !this.drag;
		const { x, y } = this.hover || {};
		const touching = this.touch && !!sel && !this.menu && !this.drag;
		const showCol = touching || (hovering && x >= m.box.right - EDGE_NEAR && y < m.box.bottom + GAP);
		const showRow = touching || (hovering && y >= m.box.bottom - EDGE_NEAR && x < m.box.right + GAP);
		this.addCol.hidden = !showCol;
		this.addRow.hidden = !showRow;
		// Cut to what the note's scrolling box shows, like the handles: scrolled under the
		// toolbar, a bar would be drawn over it (they are fixed, above the page). Measured past the
		// table's own sideways scroll box, which the bars sit just outside of.
		const room = showCol || showRow ? visibleArea(m.tableEl.closest(".tableWrapper")?.parentElement || m.tableEl) : clip;
		if (showCol) {
			const top = Math.max(m.box.top, room.top);
			const bottom = Math.min(m.box.bottom, room.bottom);
			// Kept on the screen; a table scrolled sideways shows it at its end.
			const left = Math.min(m.box.right + GAP, room.right - COL_BAR_W);
			// With room past the table's end (smart-table-view.js: makeRoom) it waits for that room, never over the last column.
			const past = m.tableEl.closest(".tableWrapper--wide") ? GAP + COL_BAR_W : -1;
			this.addCol.hidden = bottom - top < 16 || m.box.right + past > room.right;
			Object.assign(this.addCol.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, height: `${Math.round(bottom - top)}px` });
		}
		if (showRow) {
			const top = m.box.bottom + GAP;
			const left = Math.max(m.box.left, room.left);
			const right = Math.min(m.box.right, room.right);
			this.addRow.hidden = top < room.top || top + ROW_BAR_H > room.bottom || right - left < 16;
			Object.assign(this.addRow.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(right - left)}px` });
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
		this.picked = { kind, target, selection: view.state.selection };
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
		const items = menuItems(this.view, menu.kind, menu.target).flatMap((item, i) => {
			const lines = item.divided ? ["-"] : [];
			if (!item.submenu) return [...lines, row(item, `${i}`, item.toggle != null ? { checked: !!item.toggle } : {})];
			const sub = item.submenu();
			const inside = sub.items.flatMap((it, j) => (it.rule ? ["-", { head: it.label }] : [row(it, `${i}.${j}`, { checked: !!(it.checked || it.toggle), value: it.end })]));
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
		const all = menuItems(this.view, menu.kind, menu.target);
		const q = menu.query.trim().toLowerCase();
		// Typing finds what sits inside Insert and More too.
		const open = q ? all.flatMap((it) => (it.folds ? it.submenu().items.map((sub) => ({ ...sub, run: sub.command || sub.run })) : [it])) : all;
		const shown = q ? open.filter((it) => `${it.label} ${it.keys || ""}`.toLowerCase().includes(q)) : open;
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
					this.colorEl.hidden = true;
					menu.index = 0;
					this.renderMenu();
				});
				this.search.addEventListener("keydown", (e) => this.menuKey(e));
			}
			this.menuEl.append(this.search);
		}
		shown.forEach((item, i) => {
			if (item.divided && i) this.menuEl.append(el("div", "pm-table-menu__rule"));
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

	/**
	 * A menu beside the row that opened it (or over the menu on a phone):
	 * `item.submenu()` gives { title, items: [{ label, end, icon, checked, toggle, command | run, rule }], search, wide }.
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
				const plain = it.checked == null && it.toggle == null;
				b.setAttribute("role", plain ? "menuitem" : it.toggle != null ? "menuitemcheckbox" : "menuitemradio");
				if (!plain) b.setAttribute("aria-checked", String(!!(it.checked || it.toggle)));
				if (it.toggle != null) b.append(el("span", `pm-table-menu__switch${it.toggle ? " is-on" : ""}`));
				if (it.checked) b.insertAdjacentHTML("beforeend", `<span class="pm-table-menu__end">${checkIcon}</span>`);
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => {
					if (it.toggle != null) {
						// A switch flips in place: both lists stay open, drawn anew.
						it.command(this.view.state, this.view.dispatch);
						this.renderMenu();
						const at = this.menu.shown.findIndex((x) => x.label === item.label);
						return this.openSub(this.menuEl.querySelectorAll(".pm-table-menu__item")[at], this.menu.shown[at]);
					}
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
		clearTimeout(this.pause);
		cancelAnimationFrame(this.frame);
		document.removeEventListener("pointermove", this.onPointerMove);
		document.removeEventListener("pointerdown", this.onPointerDown, true);
		window.removeEventListener("scroll", this.reposition, true);
		window.removeEventListener("resize", this.reposition);
		this.view.dom.removeEventListener("contextmenu", this.onContext);
		window.removeEventListener("keydown", this.onEscape, true);
		document.documentElement.classList.remove("is-dragging-table", "is-adding-table", "is-adding-table--col", "is-adding-table--row");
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
