// A "highlight" mark for the body editor (`==text==`), which Milkdown doesn't
// ship out of the box. Modeled directly on `@milkdown/preset-gfm`'s
// strikethrough mark (same $markSchema/$command/$inputRule/$remark shape),
// swapping in remark-highlight-mark for the `==...==` markdown syntax.
import { markRule } from "@milkdown/kit/prose";
import { toggleMark } from "@milkdown/kit/prose/commands";
import { $command, $inputRule, $markSchema, $remark } from "@milkdown/kit/utils";
import { remarkHighlightMark } from "remark-highlight-mark";

export const highlightSchema = $markSchema("highlight", () => ({
	parseDOM: [{ tag: "mark" }],
	toDOM: () => ["mark", { class: "note-highlight" }, 0],
	parseMarkdown: {
		match: (node) => node.type === "highlight",
		runner: (state, node, markType) => {
			state.openMark(markType);
			state.next(node.children);
			state.closeMark(markType);
		},
	},
	toMarkdown: {
		match: (mark) => mark.type.name === "highlight",
		runner: (state, mark) => {
			state.withMark(mark, "highlight");
		},
	},
}));

export const toggleHighlightCommand = $command("ToggleHighlight", (ctx) => () => toggleMark(highlightSchema.type(ctx)));

const highlightInputRule = $inputRule((ctx) => markRule(/(?<![\w:/])(==)([^=]+)\1(?!\w|\/)$/, highlightSchema.type(ctx)));

const remarkHighlightPlugin = $remark("remarkHighlightMark", () => remarkHighlightMark);

export function highlightFeature(editor) {
	editor.use([remarkHighlightPlugin, highlightSchema, toggleHighlightCommand, highlightInputRule]);
}
