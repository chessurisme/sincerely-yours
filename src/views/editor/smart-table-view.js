// How every table sits in the editor: its scrolling box, its columns' widths, and a
// smart table's Calculate row.
import { TableMap, updateColumnsOnResize } from "prosemirror-tables";
import { calcEl } from "../smart-cells.js";
import { phone } from "../media-queries.js";
import { columnsOf, columnTexts, el } from "./smart-table-cells.js";
import { hosts } from "./smart-table-decorations.js";

/** Columns no one has sized take this much room at least (prosemirror-tables' resizing reads it too). */
export const CELL_MIN = 120;
// Less in a table as wide as the words, so a new one's three columns fit a phone's.
const FILL_MIN = 100;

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
		this.colgroup = this.table.appendChild(document.createElement("colgroup"));
		this.contentDOM = this.table.appendChild(document.createElement("tbody"));
		this.foot = null;
		this.sig = "";
		this.paint();
		this.sizes = new ResizeObserver(() => this.makeRoom());
		this.sizes.observe(this.table);
		this.sizes.observe(this.dom);
	}

	/**
	 * On a phone, a table wider than the note scrolls a little past both its ends
	 * (`.tableWrapper--wide`), so its first and last columns come away from the
	 * screen's edge. The table itself stays where it is as the room comes and goes.
	 */
	makeRoom() {
		const { dom, table } = this;
		const padding = () => parseFloat(getComputedStyle(dom).paddingLeft) || 0;
		// The words' column: the box less its margins, whether or not the room is there now.
		const column = this.view.dom.contains(dom) ? dom.parentElement.clientWidth : 0;
		const wide = phone.matches && column > 0 && table.offsetWidth > column + 1;
		if (wide === dom.classList.contains("tableWrapper--wide")) return;
		const before = padding();
		const left = dom.scrollLeft;
		// A column just added has scrolled it to its end (table-controls.js: addLines).
		const atEnd = left > 0 && left + dom.clientWidth >= dom.scrollWidth - 1;
		dom.classList.toggle("tableWrapper--wide", wide);
		dom.scrollLeft = wide && atEnd ? dom.scrollWidth : left + padding() - before;
	}

	destroy() {
		this.sizes.disconnect();
	}

	paint() {
		const { attrs } = this.node;
		const cls = [attrs.pinRow && "table--pin-row", attrs.pinCol && "table--pin-col", attrs.smart && "table--smart", attrs.fill && "table--fill"].filter(Boolean).join(" ");
		if (this.table.className !== cls) this.table.className = cls;
		const least = attrs.fill ? FILL_MIN : CELL_MIN;
		this.table.style.setProperty("--default-cell-min-width", `${least}px`);
		updateColumnsOnResize(this.node, this.colgroup, this.table, least);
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
