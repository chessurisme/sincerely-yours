// Smart tables in the body editor: the plugin that ties the smart-table-*.js files
// together, and the keys on a smart cell (models/smart-table.js has the rules). How
// each type shows and is picked: docs/wiki/smart-tables.md.
import "../../styles/editor/smart-table.css";
import { Plugin, PluginKey } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { PICKED_TYPES } from "../../models/smart-table.js";
import { cellRef, setCell, smartCellAt, tableAt } from "./smart-table-cells.js";
import { cursorCell, decorate, hosts, nextDecorations } from "./smart-table-decorations.js";
import { Pickers } from "./smart-table-pickers.js";

const smartKey = new PluginKey("smartTable");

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
