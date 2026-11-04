// A footnote in the body editor (body-editor.js, and its toolbar in menus.js).
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../../models/markdown-schema.js";
import { footnotesToggleEl } from "../footnotes-toggle.js";
import { changedRanges } from "./changed-blocks.js";

const { nodes, marks } = schema;

/**
 * Adds a footnote at the cursor: a small number that links to its note, and
 * the note itself at the end, as the next item of the note's footnotes (a
 * numbered list under a line, made the first time). The cursor goes to the
 * note, ready to write it. Cards and the reader show the number as a button
 * that opens its note (views/reader/footnotes.js).
 */
export function insertFootnote(state, dispatch) {
	const { selection } = state;
	if (selection.$from.parent.type.spec.code) return false;
	let max = 0;
	state.doc.descendants((node) => {
		const link = node.isText && marks.link.isInSet(node.marks);
		const n = link && /^#fn-(\d+)$/.exec(link.attrs.href || "")?.[1];
		if (n) max = Math.max(max, +n);
		return true;
	});
	const n = max + 1;
	if (!dispatch) return true;
	const mark = marks.link.create({ href: `#fn-${n}`, title: null });
	// After the selected words, if any: they stay as they are.
	let tr = state.tr.insert(selection.to, schema.text(String(n), [mark])).removeStoredMark(marks.link);
	const { doc } = tr;
	// The notes: the last numbered list at the top level, once there's a footnote.
	const list = max > 0 ? notesList(doc) : null;
	const notes = list ? list.pos : -1;
	const note = nodes.list_item.create(null, nodes.paragraph.create());
	let at;
	if (notes >= 0) {
		const list = doc.nodeAt(notes);
		at = notes + list.nodeSize - 1;
		tr = tr.insert(at, note);
		at += 2;
	} else {
		// Trailing empty lines go; the notes sit under a line at the very end.
		let end = doc.content.size;
		while (doc.lastChild && end > 0) {
			const last = doc.resolve(end).nodeBefore;
			if (!last || last.type !== nodes.paragraph || last.content.size) break;
			end -= last.nodeSize;
		}
		const parts = [nodes.horizontal_rule.create(), nodes.ordered_list.create({ order: 1, tight: true }, note)];
		tr = tr.replaceWith(end, doc.content.size, parts);
		// Inside the new note's line: past the rule, the list, the item and the paragraph.
		at = end + 4;
	}
	tr.setSelection(TextSelection.create(tr.doc, at));
	dispatch(tr.scrollIntoView());
	return true;
}

// ── Keeping footnotes in order ────────────────────────────────────────────
//
// Footnote marks are numbered by where they stand in the text (1, 2, 3 from
// the top), and their notes follow the same order. Adding a footnote between
// two others, or deleting one, renumbers the rest; a note whose mark was just
// deleted goes with it. Notes that never had a mark are left alone.

const FN_RE = /^#fn-(\d+)$/;

/** Every footnote mark in the text, top to bottom: { from, to, n, node }. */
function footnoteRefs(doc, notesPos) {
	const refs = [];
	doc.descendants((node, pos) => {
		if (notesPos != null && pos >= notesPos) return false;
		const link = node.isText && marks.link.isInSet(node.marks);
		const m = link && FN_RE.exec(link.attrs.href || "");
		if (m) refs.push({ from: pos, to: pos + node.nodeSize, n: +m[1], node, link });
		return true;
	});
	return refs;
}

/** The footnotes' list: the last numbered list at the top level, right under a line. */
function notesList(doc) {
	let found = null;
	let prev = null;
	doc.forEach((node, offset) => {
		if (node.type === nodes.ordered_list && !node.attrs.kind && prev?.type === nodes.horizontal_rule) found = { node, pos: offset };
		if (node.type !== nodes.paragraph || node.content.size) prev = node;
	});
	return found;
}

export function renumberFootnotes(oldState, newState) {
	const notes = notesList(newState.doc);
	const refs = footnoteRefs(newState.doc, notes ? notes.pos : null);
	// Notes with no footnotes before or after: someone's own list under a line, left alone.
	const before = new Set(footnoteRefs(oldState.doc, notesList(oldState.doc)?.pos).map((r) => r.n));
	if (!refs.length && !before.size) return null;
	// Old number → new, by first appearance.
	const order = [];
	for (const r of refs) if (!order.includes(r.n)) order.push(r.n);
	const renumber = new Map(order.map((n, i) => [n, i + 1]));
	const marksMove = refs.some((r) => renumber.get(r.n) !== r.n);
	let listChanged = false;
	let newItems = null;
	let selItem = -1;
	if (notes) {
		const start = notes.node.attrs.order || 1;
		const items = [];
		notes.node.forEach((item) => items.push(item));
		const used = new Set();
		const placed = [];
		for (const n of order) {
			const i = n - start;
			if (i >= 0 && i < items.length && !used.has(i)) {
				used.add(i);
				placed.push(i);
			}
		}
		const rest = items.map((_, i) => i).filter((i) => !used.has(i) && !(before.has(i + start) && !renumber.has(i + start)));
		const finalOrder = [...placed, ...rest];
		listChanged = finalOrder.length !== items.length || finalOrder.some((i, k) => i !== k) || start !== 1;
		if (listChanged) {
			newItems = finalOrder.map((i) => items[i]);
			// Where the cursor was among the notes, so it stays in the same one.
			const { from } = newState.selection;
			if (from > notes.pos && from < notes.pos + notes.node.nodeSize) {
				let p = notes.pos + 1;
				items.forEach((item, i) => {
					if (from >= p && from <= p + item.nodeSize) selItem = finalOrder.indexOf(i);
					p += item.nodeSize;
				});
			}
		}
	}
	if (!marksMove && !listChanged) return null;
	const tr = newState.tr;
	if (listChanged) {
		if (newItems.length) {
			tr.replaceWith(notes.pos, notes.pos + notes.node.nodeSize, nodes.ordered_list.create({ ...notes.node.attrs, order: 1 }, newItems));
			if (selItem >= 0) {
				let p = notes.pos + 1;
				for (let i = 0; i < selItem; i++) p += newItems[i].nodeSize;
				const end = p + newItems[selItem].firstChild.nodeSize; // the end of the note's first line
				tr.setSelection(TextSelection.create(tr.doc, Math.min(end, tr.doc.content.size)));
			}
		} else {
			// No notes left: the list goes, and the line over it.
			const line = tr.doc.resolve(notes.pos).nodeBefore;
			const from = line && line.type === nodes.horizontal_rule ? notes.pos - line.nodeSize : notes.pos;
			tr.delete(from, notes.pos + notes.node.nodeSize);
		}
	}
	// The marks, last first, so earlier positions don't move.
	for (const r of [...refs].reverse()) {
		const n = renumber.get(r.n);
		if (n === r.n) continue;
		const link = marks.link.create({ ...r.link.attrs, href: `#fn-${n}` });
		const kept = r.node.marks.filter((m) => m.type !== marks.link);
		tr.replaceWith(r.from, r.to, schema.text(String(n), link.addToSet(kept)));
	}
	return tr.setMeta("addToHistory", true);
}

// ── Notes at the very bottom ───────────────────────────────────────────────
//
// The notes (the line and the list under it) stay the last thing in the
// note: anything written after them moves up above the line, so they're
// always at the very bottom. Only when the note has footnote marks, so
// someone's own list under a line is left where it is.

/** `tr` with the notes moved back to the end if something was written after them. */
export function keepNotesLast(tr) {
	const notes = notesList(tr.doc);
	if (!notes || !footnoteRefs(tr.doc, notes.pos).length) return tr;
	const end = notes.pos + notes.node.nodeSize;
	// Only empty lines after them: nothing to move.
	let written = false;
	tr.doc.forEach((node, offset) => {
		if (offset >= end && !(node.type === nodes.paragraph && !node.content.size)) written = true;
	});
	if (!written) return tr;
	const line = tr.doc.resolve(notes.pos).nodeBefore;
	const from = line && line.type === nodes.horizontal_rule ? notes.pos - line.nodeSize : notes.pos;
	const block = tr.doc.slice(from, end).content;
	tr.delete(from, end);
	// The trailing empty lines stay at the end of the writing, above the notes.
	tr.insert(tr.doc.content.size, block);
	return tr;
}

// Whether a footnote mark is in `node` between `from` and `to` (all of it by default).
function hasFootnoteMark(node, from = 0, to = node.content.size) {
	let found = false;
	node.nodesBetween(from, to, (child) => {
		if (found) return false;
		const link = child.isText && marks.link.isInSet(child.marks);
		if (link && FN_RE.test(link.attrs.href || "")) found = true;
		return !found;
	});
	return found;
}

const footnoteKey = new PluginKey("footnotes");

/** Renumbers footnotes after any change to the text (see renumberFootnotes). */
export function footnotePlugin() {
	return new Plugin({
		key: footnoteKey,
		// Whether the note has any footnote. Most have none: then a key press
		// only looks at what it typed, not the whole note, to keep it so.
		state: {
			init: (_, state) => hasFootnoteMark(state.doc),
			apply(tr, had) {
				if (!tr.docChanged) return had;
				if (had) return hasFootnoteMark(tr.doc);
				const size = tr.doc.content.size;
				return changedRanges(tr).some(([from, to]) => to > from && hasFootnoteMark(tr.doc, Math.max(0, from), Math.min(size, to)));
			},
		},
		appendTransaction(trs, oldState, newState) {
			if (!trs.some((tr) => tr.docChanged)) return null;
			if (!footnoteKey.getState(oldState) && !footnoteKey.getState(newState)) return null;
			const tr = renumberFootnotes(oldState, newState) || newState.tr;
			keepNotesLast(tr);
			return tr.docChanged ? tr.setMeta("addToHistory", true) : null;
		},
		props: {
			// The notes in small type under a short line, with "Notes" over
			// them to fold them (views/footnotes-fold.js). Folded, they still
			// open while the caret is in them (a footnote just added, say).
			decorations(state) {
				if (!footnoteKey.getState(state)) return null;
				const notes = notesList(state.doc);
				if (!notes || !footnoteRefs(state.doc, notes.pos).length) return null;
				const end = notes.pos + notes.node.nodeSize;
				const { from, to } = state.selection;
				const inside = from > notes.pos && to < end;
				const count = notes.node.childCount;
				const decos = [
					Decoration.node(notes.pos, end, { class: `footnotes${inside ? " footnotes--open" : ""}` }),
					Decoration.widget(notes.pos, () => footnotesToggleEl(count), { side: -1, key: `fn-toggle-${count}`, ignoreSelection: true, stopEvent: () => true }),
				];
				const line = state.doc.resolve(notes.pos).nodeBefore;
				if (line && line.type === nodes.horizontal_rule) decos.push(Decoration.node(notes.pos - line.nodeSize, notes.pos, { class: "footnotes-rule" }));
				return DecorationSet.create(state.doc, decos);
			},
		},
	});
}
