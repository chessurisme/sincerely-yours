// LaTeX math in the editor (models/markdown-schema.js has the nodes, utils/tex.js draws them).
//   - `$x^2$` typed in a line becomes math there; Backspace just after it
//     turns it back into its TeX, to fix;
//   - tapping math in a line opens the equation pop-up (views/editor/math-popup.js)
//     to write it: the math drawn as you type, with structures and symbols to
//     build it from (emptied, it's gone);
//   - `$` and a space (or Enter) on an empty line starts a block of math, as
//     does Math in the "/" menu: its TeX is typed straight in, the math drawn
//     under it, and only the math shows once the cursor leaves it; tapping the
//     drawn math opens the same pop-up;
//   - Mod-Shift-M makes the selected words math, or puts in new math to fill.
import { InputRule } from "prosemirror-inputrules";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../../models/markdown-schema.js";
import { texToHTML } from "../../utils/tex.js";
import { addLineAfter } from "./line-after.js";

const { nodes, marks } = schema;

// ── Typing ────────────────────────────────────────────────────────────────

/** `$x^2$`: the closing dollar makes it math (not in code, not after a word or a backslash). */
export const inlineMathRule = new InputRule(/(?<![\w\\$])\$([^\s$](?:[^$]*[^\s\\$])?)\$$/, (state, match, start, end) => {
	const $start = state.doc.resolve(start);
	if ($start.parent.type.spec.code || state.doc.rangeHasMark(start, end - 1, marks.code) || state.storedMarks?.some((m) => m.type === marks.code)) return null;
	if (!$start.parent.inlineContent) return null;
	return state.tr.replaceWith(start, end, nodes.math_inline.create({ tex: match[1] }));
});

/** `$$` and a space on an otherwise empty line starts a block of math. */
export const blockMathRule = new InputRule(/^\$\$\s$/, (state, _match, start, end) => {
	const $start = state.doc.resolve(start);
	if ($start.parent.type !== nodes.paragraph) return null;
	const tr = state.tr.delete(start, end);
	const $pos = tr.doc.resolve(start);
	if (!$pos.node(-1).canReplaceWith($pos.index(-1), $pos.indexAfter(-1), nodes.math_block)) return null;
	tr.setBlockType(start, start, nodes.math_block);
	return addLineAfter(tr, nodes.math_block);
});

/** Enter on a line holding only `$$` starts a block of math there. */
export function enterBlockMath(state, dispatch) {
	const { $from, empty } = state.selection;
	if (!empty || $from.parent.type !== nodes.paragraph || $from.parent.textContent !== "$$" || $from.parentOffset !== 2) return false;
	if (dispatch) {
		const tr = state.tr.delete($from.start(), $from.end());
		tr.setBlockType($from.start(), $from.start(), nodes.math_block);
		dispatch(addLineAfter(tr, nodes.math_block).scrollIntoView());
	}
	return true;
}

/** Backspace just after math in a line turns it back into `$tex` text, to fix (a `$` typed after makes it math again). */
export function unwrapInlineMath(state, dispatch) {
	const { $from, empty } = state.selection;
	const before = empty && $from.nodeBefore;
	if (!before || before.type !== nodes.math_inline) return false;
	if (dispatch) {
		const at = $from.pos - before.nodeSize;
		const text = `$${before.attrs.tex}`;
		dispatch(state.tr.replaceWith(at, $from.pos, schema.text(text)).scrollIntoView());
	}
	return true;
}

/** Mod-Shift-M: the selected words become math; with nothing selected, new math goes in and its box opens. */
export function insertInlineMath(state, dispatch) {
	const { from, to, empty, $from } = state.selection;
	if ($from.parent.type.spec.code || !$from.parent.inlineContent) return false;
	if (!empty && !$from.sameParent(state.doc.resolve(to))) return false;
	if (dispatch) {
		const tex = empty ? "" : state.doc.textBetween(from, to, " ");
		const tr = state.tr.replaceSelectionWith(nodes.math_inline.create({ tex }), false);
		tr.setSelection(NodeSelection.create(tr.doc, from));
		dispatch(tr.scrollIntoView());
	}
	return true;
}

// ── How math looks in the editor ──────────────────────────────────────────

/** Math in a line: drawn; tapped, the equation pop-up opens to change it. */
export class MathInlineView {
	constructor(node, view, getPos) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.dom = document.createElement("span");
		this.dom.className = "math-inline";
		this.dom.contentEditable = "false";
		this.render();
	}

	render() {
		const { tex } = this.node.attrs;
		this.dom.dataset.tex = tex;
		this.dom.classList.toggle("math-inline--empty", !tex.trim());
		if (tex.trim()) this.dom.innerHTML = texToHTML(tex);
		else this.dom.textContent = "math";
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		const changed = node.attrs.tex !== this.node.attrs.tex;
		this.node = node;
		if (changed) this.render();
		return true;
	}

	selectNode() {
		this.dom.classList.add("ProseMirror-selectednode");
		if (this.view.editable) this.openPopup();
	}

	deselectNode() {
		this.dom.classList.remove("ProseMirror-selectednode");
	}

	/** Opens the pop-up on this math (once: the selection changing while it is open does not open another). */
	openPopup() {
		if (this.popup) return;
		this.popup = true;
		import("./math-popup.js")
			.then(({ openMathPopup }) =>
				openMathPopup({
					tex: this.node.attrs.tex,
					onApply: (tex) => this.apply(tex),
					onClose: () => {
						this.popup = false;
						this.leaveIfEmpty();
						this.view.focus();
					},
				}),
			)
			.catch(() => (this.popup = false));
	}

	/** Writes the pop-up's TeX into the math; emptied, the math is taken out. The cursor goes after it. */
	apply(tex) {
		const pos = this.getPos();
		if (pos == null) return;
		const { state } = this.view;
		let tr = state.tr;
		if (!tex.trim()) {
			tr = tr.delete(pos, pos + this.node.nodeSize);
			tr.setSelection(TextSelection.create(tr.doc, pos));
		} else {
			if (tex !== this.node.attrs.tex) tr = tr.setNodeMarkup(pos, null, { tex });
			tr.setSelection(TextSelection.create(tr.doc, pos + this.node.nodeSize));
		}
		this.view.dispatch(tr);
	}

	leaveIfEmpty() {
		if (this.node.attrs.tex.trim()) return;
		const pos = this.getPos();
		if (pos == null) return;
		this.view.dispatch(this.view.state.tr.delete(pos, pos + this.node.nodeSize));
	}

	stopEvent() {
		return false;
	}

	ignoreMutation() {
		return true;
	}
}

/** A block of math: its TeX typed straight in (shown while the cursor is in it) and the math drawn under it. */
export class MathBlockView {
	constructor(node, view, getPos) {
		this.node = node;
		this.dom = document.createElement("div");
		this.dom.className = "math-block";
		const pre = document.createElement("pre");
		pre.className = "math-block__tex";
		pre.spellcheck = false;
		this.contentDOM = document.createElement("code");
		pre.append(this.contentDOM);
		this.preview = document.createElement("div");
		this.preview.className = "math-block__math";
		this.preview.contentEditable = "false";
		// Tapping the math opens the equation pop-up on its TeX.
		this.preview.addEventListener("mousedown", (e) => {
			if (!view.editable) return;
			e.preventDefault();
			const pos = getPos();
			if (pos == null) return;
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + this.node.nodeSize - 1)));
			import("./math-popup.js")
				.then(({ openMathPopup }) =>
					openMathPopup({
						tex: this.node.textContent,
						block: true,
						onApply: (tex) => {
							const at = getPos();
							if (at == null) return;
							const { state } = view;
							const content = tex ? schema.text(tex) : null;
							view.dispatch(state.tr.replaceWith(at + 1, at + 1 + this.node.content.size, content || []));
						},
						onClose: () => view.focus(),
					}),
				)
				.catch(() => {});
		});
		this.dom.append(pre, this.preview);
		this.render();
	}

	render() {
		const tex = this.node.textContent;
		this.dom.classList.toggle("math-block--empty", !tex.trim());
		if (tex === this.drawn) return;
		this.drawn = tex;
		if (tex.trim()) this.preview.innerHTML = texToHTML(tex, true);
		else this.preview.textContent = "Type LaTeX above, like \\frac{a}{b}";
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.render();
		return true;
	}

	ignoreMutation(m) {
		return !this.contentDOM.contains(m.target);
	}
}

// ── The block being typed in ──────────────────────────────────────────────

/** Marks the block of math holding the cursor, so its TeX shows (styles: .math-block.is-editing). */
export function mathEditingPlugin() {
	return new Plugin({
		props: {
			decorations(state) {
				const { $from } = state.selection;
				for (let d = $from.depth; d > 0; d--) {
					const node = $from.node(d);
					if (node.type !== nodes.math_block) continue;
					const pos = $from.before(d);
					return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: "is-editing" })]);
				}
				return null;
			},
		},
	});
}
