// Words outside a table picked together with it: the whole table is picked, and
// shows as one block, not as words in some of its cells. Copying, cutting, deleting
// or typing over it takes the whole table.
import { Plugin, Selection, TextSelection } from "prosemirror-state";
import { CellSelection, fixTables, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { nodes } from "./smart-table-cells.js";

// The outermost table around `$pos` that doesn't hold `other` too: { from, to }, or null.
function tableHolding($pos, other) {
	for (let d = 1; d <= $pos.depth; d++) {
		if ($pos.node(d).type !== nodes.table) continue;
		const from = $pos.before(d);
		const to = $pos.after(d);
		if (other < from || other > to) return { from, to };
	}
	return null;
}

/** The picked range with any table it ends inside taken whole: { from, to }, or null when it ends in none. */
export function spanOf({ selection }) {
	if (selection.empty || selection instanceof CellSelection) return null;
	const { $from, $to, from, to } = selection;
	const first = tableHolding($from, to);
	const last = tableHolding($to, from);
	// Three clicks on the line above a table reach its first cell: that is only the line.
	if (last && !first && to <= last.from + 4) return null;
	return first || last ? { from: first ? first.from : from, to: last ? last.to : to } : null;
}

/** Takes the picked words and tables out, writing `text` in their place. True when there was a span. */
function replaceSpan(view, text = "") {
	const span = spanOf(view.state);
	if (!span) return false;
	const tr = view.state.tr.delete(span.from, span.to);
	// The cursor stays where the picked words were, not at the start of what comes next.
	tr.setSelection(Selection.near(tr.doc.resolve(span.from)));
	if (text) tr.insertText(text);
	view.dispatch(tr.scrollIntoView());
	return true;
}

function tint(state) {
	const { selection } = state;
	if (selection.empty || selection instanceof CellSelection) return null;
	const { from, to } = spanOf(state) || selection;
	const decos = [];
	state.doc.nodesBetween(from, to, (node, pos) => {
		if (node.type !== nodes.table) return node.isBlock && !node.isTextblock;
		// Words picked inside one cell are only words.
		if (from > pos && to < pos + node.nodeSize) return false;
		decos.push(Decoration.node(pos, pos + node.nodeSize, { class: "table-in-pick" }));
		return false;
	});
	return decos.length ? DecorationSet.create(state.doc, decos) : null;
}

/** The table under a point on screen: { pos, node }, or null. */
function tableUnder(view, x, y) {
	const box = document.elementFromPoint(x, y)?.closest(".tableWrapper");
	if (!box || !view.dom.contains(box)) return null;
	const pos = view.posAtDOM(box, 0) - 1;
	const node = pos >= 0 ? view.state.doc.nodeAt(pos) : null;
	return node?.type === nodes.table ? { pos, node } : null;
}

export function tableSpanPlugin() {
	let over = false; // a drag that began in words is over a table now
	// A smart cell hides its words behind chips, so the browser finds no spot there to
	// pick up to. The drag picks the table itself instead, whatever cell it is over.
	const drag = (view, down) => {
		const anchor = view.posAtCoords({ left: down.clientX, top: down.clientY })?.pos;
		if (anchor == null || tableUnder(view, down.clientX, down.clientY)) return;
		const move = (e) => {
			if (!(e.buttons & 1) || view.isDestroyed) return stop();
			const { doc } = view.state;
			const table = tableUnder(view, e.clientX, e.clientY);
			over = !!table && anchor <= doc.content.size;
			if (!over) return;
			const from = anchor <= table.pos;
			const head = Selection.near(doc.resolve(from ? table.pos + table.node.nodeSize - 2 : table.pos + 2), from ? -1 : 1).$head;
			const selection = TextSelection.between(doc.resolve(anchor), head);
			if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection));
		};
		const stop = () => {
			window.removeEventListener("mousemove", move);
			window.removeEventListener("mouseup", stop);
			window.removeEventListener("dragstart", stop);
			// The browser tells of its own last pick a moment after the button is up.
			setTimeout(() => (over = false), 50);
		};
		window.addEventListener("mousemove", move);
		window.addEventListener("mouseup", stop);
		window.addEventListener("dragstart", stop);
	};
	return new Plugin({
		props: {
			createSelectionBetween: (view) => (over ? view.state.selection : null),
			decorations: tint,
			transformCopied(slice, view) {
				const span = spanOf(view.state);
				return span ? view.state.doc.slice(span.from, span.to) : slice;
			},
			handleKeyDown: (view, e) => ["Backspace", "Delete"].includes(e.key) && replaceSpan(view),
			handleTextInput: (view, _from, _to, text) => replaceSpan(view, text),
			handleDOMEvents: {
				mousedown(view, e) {
					if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) drag(view, e);
					return false;
				},
				cut(view, e) {
					const span = view.editable && e.clipboardData && spanOf(view.state);
					if (!span) return false;
					const { dom, text } = view.serializeForClipboard(view.state.selection.content());
					e.preventDefault();
					e.clipboardData.clearData();
					e.clipboardData.setData("text/html", dom.innerHTML);
					e.clipboardData.setData("text/plain", text);
					return replaceSpan(view);
				},
				// A phone's keyboard deletes without a key press.
				beforeinput(view, e) {
					if (!view.editable || !e.inputType?.startsWith("delete") || e.inputType === "deleteByCut" || !replaceSpan(view)) return false;
					e.preventDefault();
					return true;
				},
			},
		},
	});
}

/** prosemirror-tables' editing, less its rule that shrinks a selection reaching into a table back out of it. */
export function tableEditingPlugin() {
	const { spec } = tableEditing();
	return new Plugin({
		...spec,
		appendTransaction: (trs, old, state) => (spanOf(state) ? fixTables(state, old) : spec.appendTransaction(trs, old, state)),
	});
}
