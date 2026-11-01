// A footnote in the body editor (body-editor.js, and its toolbar in menus.js).
import { TextSelection } from "prosemirror-state";
import { schema } from "../../models/markdown-schema.js";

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
	let notes = -1;
	if (max > 0) {
		doc.forEach((node, offset) => {
			if (node.type === nodes.ordered_list && !node.attrs.kind) notes = offset;
		});
	}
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
