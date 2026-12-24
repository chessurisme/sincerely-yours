// What the line the cursor is on is: its kind of text, the list it is in and
// the box around it. The Notepad's toolbar lights its buttons from this
// (views/editor/menus.js, views/editor/dock-panel.js). No DOM.
import { Selection } from "prosemirror-state";

/**
 * { text: "paragraph" | "heading1".."heading6" | "code" | "math",
 *   list: "" | "bullet" | "ordered" | "task", box: "" | "callout" | "quote" },
 * the list and the box being the closest ones around the cursor.
 */
export function blockAt(state) {
	// The whole note picked starts outside every line: its first line speaks for it.
	let { $from } = state.selection;
	if (!$from.parent.isTextblock) $from = Selection.findFrom($from, 1, true)?.$from || $from;
	const { type, attrs } = $from.parent;
	const text = type.name === "heading" ? `heading${attrs.level}` : { code_block: "code", math_block: "math" }[type.name] || "paragraph";
	let list = "";
	let box = "";
	let task = null;
	for (let d = $from.depth; d > 0; d--) {
		const node = $from.node(d);
		const name = node.type.name;
		if (name === "list_item" && task == null) task = node.attrs.checked != null;
		if (!list && name === "ordered_list") list = task ? "task" : "ordered";
		if (!list && name === "bullet_list") list = task ? "task" : "bullet";
		if (!box && name === "callout") box = "callout";
		if (!box && name === "blockquote") box = "quote";
	}
	return { text, list, box };
}
