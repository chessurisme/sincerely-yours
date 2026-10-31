// A new code block, callout or table comes with an empty line after it, so
// there's always somewhere to keep writing below it. New inline code comes
// with a space after it, so the next words aren't code too.
import { InputRule } from "prosemirror-inputrules";
import { schema } from "../../models/markdown-schema.js";

const { nodes, marks } = schema;

/** Adds an empty line after the `type` block holding the cursor, unless one is already there. */
export function addLineAfter(tr, type) {
	const { $from } = tr.selection;
	for (let d = $from.depth; d > 0; d--) {
		if ($from.node(d).type !== type) continue;
		const after = $from.after(d);
		const $after = tr.doc.resolve(after);
		const next = $after.nodeAfter;
		if (next && next.type === nodes.paragraph && next.content.size === 0) return tr;
		const parent = $after.parent;
		const index = $after.index();
		if (parent.canReplaceWith(index, index, nodes.paragraph)) tr.insert(after, nodes.paragraph.create());
		return tr;
	}
	return tr;
}

/** A command that, when it runs, also leaves an empty line after the `type` block it made. */
export function withLineAfter(command, type) {
	return (state, dispatch, view) => command(state, dispatch && ((tr) => dispatch(addLineAfter(tr, type))), view);
}

/** The same input rule, with an empty line after the `type` block it made. */
export function lineAfterRule(rule, type) {
	return new InputRule(rule.match, (state, match, start, end) => {
		const tr = rule.handler(state, match, start, end);
		return tr && addLineAfter(tr, type);
	});
}

/** A plain space right after inline code ending at `pos` (unless one is there), with the cursor after it. */
export function addSpaceAfterCode(tr, pos) {
	const next = tr.doc.resolve(pos).nodeAfter;
	if (next && next.isText && /^\s/.test(next.text) && !marks.code.isInSet(next.marks)) return tr;
	tr.insert(pos, schema.text(" "));
	tr.removeStoredMark(marks.code);
	return tr;
}
