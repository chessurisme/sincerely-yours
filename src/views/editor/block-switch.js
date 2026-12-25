// Choosing a block (the "/" menu or the docked row) turns the line the cursor
// is on into that block, instead of putting the new block inside the old one:
//   - a list item asked to be a divider leaves the list and becomes one;
//   - a bullet list asked to be numbered (or a checklist) becomes that list;
//   - the block it already is switches back to plain text (a toggle);
//   - a picture or divider that's tapped is replaced by the new block;
//   - a new table or Canvas board goes under the current table;
//   - in a callout or quote, a list, heading, picture or other block stays inside it.
// Everything happens in one step, so a single undo puts it all back.
import { setBlockType, wrapIn } from "prosemirror-commands";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { liftTarget } from "prosemirror-transform";
import { schema } from "../../models/markdown-schema.js";

const { nodes } = schema;
const LISTS = [nodes.bullet_list, nodes.ordered_list];
const WRAPPERS = [nodes.callout, nodes.blockquote];

/** Innermost ancestor of the cursor whose type is in `types`: { node, depth, pos } or null. */
function around($pos, types) {
	for (let d = $pos.depth; d > 0; d--) {
		const node = $pos.node(d);
		if (types.includes(node.type)) return { node, depth: d, pos: $pos.before(d) };
	}
	return null;
}

/** Runs commands one after another on a scratch state; `commit` dispatches them as one transaction. */
function chain(view) {
	let st = view.state;
	const steps = [];
	return {
		get state() {
			return st;
		},
		run(command) {
			return command(st, (tr) => {
				steps.push(...tr.steps);
				st = st.apply(tr);
			});
		},
		commit() {
			const tr = view.state.tr;
			for (const step of steps) tr.step(step);
			tr.setSelection(st.selection.getBookmark().resolve(tr.doc));
			view.dispatch(tr.scrollIntoView());
		},
	};
}

/** Makes room where a tapped picture or divider was, or below a table. */
function clearSpot(c, kind) {
	const { selection } = c.state;
	// A tapped divider (a block) or picture (inline in its line) gives up its place.
	if (selection instanceof NodeSelection && (selection.node.type === nodes.horizontal_rule || selection.node.type === nodes.image)) {
		c.run((state, dispatch) => {
			const { from, to, node } = state.selection;
			const tr = node.isBlock ? state.tr.replaceWith(from, to, nodes.paragraph.create()) : state.tr.delete(from, to);
			tr.setSelection(TextSelection.near(tr.doc.resolve(node.isBlock ? from + 1 : from)));
			dispatch(tr);
			return true;
		});
		return;
	}
	const table = around(selection.$from, [nodes.table]);
	if (!table || (kind !== "table" && kind !== "canvas")) return;
	c.run((state, dispatch) => {
		const empty = !table.node.textContent.trim() && !hasImage(table.node);
		const end = table.pos + table.node.nodeSize;
		const tr = empty ? state.tr.replaceWith(table.pos, end, nodes.paragraph.create()) : state.tr.insert(end, nodes.paragraph.create());
		tr.setSelection(TextSelection.near(tr.doc.resolve((empty ? table.pos : end) + 1)));
		dispatch(tr);
		return true;
	});
}

function hasImage(node) {
	let found = false;
	node.descendants((n) => {
		if (n.type === nodes.image) found = true;
		return !found;
	});
	return found;
}

/** Lists: the same kind switches off; another kind changes the whole list. True when handled. */
function switchList(c, kind) {
	const { $from } = c.state.selection;
	const list = around($from, LISTS);
	const item = around($from, [nodes.list_item]);
	if (!list || !item) return false;
	const now = item.node.attrs.checked != null ? "task" : list.node.type === nodes.ordered_list ? "ordered" : "bullet";
	if (now === kind) {
		// Back to plain text: out of every list it's in.
		for (let i = 0; i < 8 && around(c.state.selection.$from, [nodes.list_item]); i++) {
			if (!c.run(liftListItem(nodes.list_item))) break;
		}
		return true;
	}
	c.run((state, dispatch) => {
		const type = kind === "ordered" ? nodes.ordered_list : nodes.bullet_list;
		const attrs = kind === "ordered" ? { order: 1, tight: list.node.attrs.tight } : { tight: list.node.attrs.tight };
		const tr = state.tr.setNodeMarkup(list.pos, type, attrs);
		// A checklist's items get boxes; any other list's lose them.
		list.node.forEach((child, offset) => {
			const checked = kind === "task" ? (child.attrs.checked ?? false) : null;
			if (child.attrs.checked !== checked) tr.setNodeMarkup(list.pos + 1 + offset, null, { ...child.attrs, checked });
		});
		dispatch(tr);
		return true;
	});
	return true;
}

/**
 * Takes the line out of every list and makes it plain text. A callout or a
 * quote around it stays, unless `all` (a callout, a quote or plain text was
 * asked for): a list, a heading or a picture chosen in a callout goes in it.
 */
function plainLine(c, all = true) {
	for (let i = 0; i < 12; i++) {
		const { $from, $to } = c.state.selection;
		const inner = around($from, all ? [nodes.list_item, ...WRAPPERS] : [nodes.list_item]);
		if (!inner) break;
		if (inner.node.type === nodes.list_item) {
			if (!c.run(liftListItem(nodes.list_item))) break;
			continue;
		}
		const range = $from.blockRange($to, (node) => node.type === inner.node.type);
		const target = range && liftTarget(range);
		if (target == null) break;
		c.run((state, dispatch) => {
			dispatch(state.tr.lift(range, target));
			return true;
		});
	}
	const parent = c.state.selection.$from.parent;
	if (parent.isTextblock && parent.type !== nodes.paragraph) c.run(setBlockType(nodes.paragraph));
}

/** What the line is now, in the same words as `kind`. */
function currentKind(state) {
	const { $from } = state.selection;
	const parent = $from.parent;
	if (parent.type === nodes.heading) return `heading${parent.attrs.level}`;
	if (parent.type === nodes.code_block) return "code";
	if (parent.type === nodes.math_block) return "math";
	const wrapper = around($from, WRAPPERS);
	if (wrapper && !around($from, [nodes.list_item])) return wrapper.node.type === nodes.callout ? "callout" : "quote";
	return "";
}

/** Inserts `blocks` in place of the line when it's empty, or under it when it has words. */
function placeBlocks(blocks, offset) {
	return (state, dispatch) => {
		const { $from } = state.selection;
		const empty = $from.parent.content.size === 0;
		const start = empty ? $from.before() : $from.after();
		const tr = empty ? state.tr.replaceWith(start, $from.after(), blocks) : state.tr.insert(start, blocks);
		tr.setSelection(TextSelection.near(tr.doc.resolve(start + offset)));
		dispatch(tr);
		return true;
	};
}

// A new canvas (views/editor/canvas-block.js) starts as one box, picked so its bar shows.
// Kept the same as models/inline-canvas.js: START, which isn't loaded with the editor.
const CANVAS_START = 'flowchart TD\n    n1["Idea"]';
function placeCanvas(state, dispatch) {
	const { $from } = state.selection;
	const empty = $from.parent.content.size === 0;
	const start = empty ? $from.before() : $from.after();
	const blocks = [nodes.canvas_block.create({ code: CANVAS_START }), nodes.paragraph.create()];
	const tr = empty ? state.tr.replaceWith(start, $from.after(), blocks) : state.tr.insert(start, blocks);
	tr.setSelection(NodeSelection.create(tr.doc, start));
	dispatch(tr.scrollIntoView());
	return true;
}

// A new table is as wide as the words around it (`fill`), and plain: no header row or column until its row or column menu adds one.
function createTable(rows = 3, cols = 3) {
	const row = () => nodes.table_row.create(null, Array.from({ length: cols }, () => nodes.table_cell.createAndFill()));
	return nodes.table.create({ fill: true }, Array.from({ length: rows }, row));
}

/** The command that makes a plain line into `kind`. */
function makeCommand(kind, toggleTaskItem, look) {
	if (kind === "paragraph") return () => true;
	if (/^heading\d$/.test(kind)) return setBlockType(nodes.heading, { level: Number(kind.slice(7)) });
	switch (kind) {
		case "callout":
			return wrapIn(nodes.callout, { icon: look?.icon || "pencil", color: look?.color || "" });
		case "quote":
			return wrapIn(nodes.blockquote);
		case "bullet":
			return wrapInList(nodes.bullet_list);
		case "ordered":
			return wrapInList(nodes.ordered_list);
		case "task":
			return toggleTaskItem;
		case "code":
			return setBlockType(nodes.code_block);
		case "math":
			return setBlockType(nodes.math_block);
		case "divider":
			return placeBlocks([nodes.horizontal_rule.create(), nodes.paragraph.create()], 2);
		case "table":
			return placeBlocks([createTable(), nodes.paragraph.create()], 4);
		case "canvas":
			return placeCanvas;
		default:
			return () => true;
	}
}

// The blocks that get an empty line after them when made (line-after.js).
const LINE_AFTER = { callout: () => nodes.callout, code: () => nodes.code_block, math: () => nodes.math_block };

/**
 * Turns the cursor's line into `kind`: "paragraph", "heading1".."heading6",
 * "callout", "quote", "bullet", "ordered", "task", "code", "math", "canvas", "divider",
 * "table" or "image" (which then calls `pickImages`). A callout can come with
 * its `look` ({ icon, color }, a preset from models/callouts.js).
 */
export function applyBlock(view, kind, { toggleTaskItem, pickImages, addLineAfter, look } = {}) {
	const c = chain(view);
	clearSpot(c, kind);
	if (["bullet", "ordered", "task"].includes(kind) && switchList(c, kind)) {
		c.commit();
		return true;
	}
	const toggledOff = kind !== "paragraph" && currentKind(c.state) === kind;
	plainLine(c, ["callout", "quote", "paragraph"].includes(kind));
	if (!toggledOff && kind !== "image") {
		c.run(makeCommand(kind, toggleTaskItem, look));
		if (LINE_AFTER[kind] && addLineAfter) {
			c.run((state, dispatch) => {
				dispatch(addLineAfter(state.tr, LINE_AFTER[kind]()));
				return true;
			});
		}
	}
	c.commit();
	if (kind === "image" && pickImages) pickImages(view);
	return true;
}
