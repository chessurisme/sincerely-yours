// The body editor's document model and its markdown round-trip: a
// ProseMirror schema (prosemirror-markdown's CommonMark schema plus task
// items, tables, strikethrough, highlight and underline) and the parser/serializer
// pair that turn a note's stored markdown into that document and back.
//
// The markdown this writes stays the same dialect notes have always been
// saved in, so cards (utils/markdown.js) and older notes keep working:
//   `==text==`   highlight      `++text++`   underline     `~~text~~` strike
//   `- [ ] item` task item      `<br />`     an empty line (blank paragraph)
//   `![alt](data:... "caption")` images, kept as base64 data URLs
//   `| a | b |` GFM tables (first row is the header)    ``` fenced code
//   `> [!pencil]` a callout: a quote whose first line names its icon, a
//                Lucide icon name (kebab-case) or an emoji
import MarkdownIt from "markdown-it";
import insPlugin from "markdown-it-ins";
import markPlugin from "markdown-it-mark";
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, schema as baseSchema } from "prosemirror-markdown";
import { Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";
import { normalizeTasks } from "../utils/tasks.js";

// ── Schema ────────────────────────────────────────────────────────────────

// `checked` is null for a plain list item, true/false for a task item.
const listItem = {
	...baseSchema.spec.nodes.get("list_item"),
	attrs: { checked: { default: null } },
	parseDOM: [
		{
			tag: "li",
			getAttrs: (dom) => {
				const box = dom.getAttribute("data-checked") ?? dom.querySelector(':scope > input[type="checkbox"]')?.checked;
				return { checked: box == null ? null : box === true || box === "true" };
			},
		},
	],
	toDOM: (node) => (node.attrs.checked == null ? ["li", 0] : ["li", { class: "task-item", "data-checked": String(node.attrs.checked) }, 0]),
};

const extraMarks = {
	strike: {
		parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }, { style: "text-decoration=line-through" }],
		toDOM: () => ["s", 0],
	},
	highlight: {
		parseDOM: [{ tag: "mark" }],
		toDOM: () => ["mark", { class: "note-highlight" }, 0],
	},
	underline: {
		parseDOM: [{ tag: "u" }, { tag: "ins" }, { style: "text-decoration=underline" }],
		toDOM: () => ["u", 0],
	},
};

// A callout: a tinted box with an icon (a Lucide name or an emoji) before
// its text. Saved as a quote whose first line is `[!icon]`.
const callout = {
	content: "block+",
	group: "block",
	defining: true,
	attrs: { icon: { default: "pencil" } },
	parseDOM: [{ tag: "div.callout", getAttrs: (dom) => ({ icon: dom.getAttribute("data-icon") || "pencil" }) }],
	toDOM: (node) => ["div", { class: "callout", "data-icon": node.attrs.icon }, 0],
};

/** `[!icon]` at the start of a quote's first line: the callout's icon. */
export const CALLOUT_MARK_RE = /^\[!([^\]\s]{1,40})\][ \t]*(?:\r?\n|$)/;

// GFM tables hold one line of inline text per cell, so a cell is a paragraph.
// `align` carries the column's `:---:` alignment through a round trip.
const tables = tableNodes({
	tableGroup: "block",
	cellContent: "paragraph+",
	cellAttributes: {
		align: {
			default: null,
			getFromDOM: (dom) => dom.style.textAlign || null,
			setDOMAttr: (value, attrs) => {
				if (value) attrs.style = `${attrs.style || ""}text-align: ${value};`;
			},
		},
	},
});

// Lists made in the editor start tight (no blank line between items when
// saved); a loose list read from markdown keeps its own `tight: false`.
const tightList = (name) => {
	const spec = baseSchema.spec.nodes.get(name);
	return { ...spec, attrs: { ...spec.attrs, tight: { default: true } } };
};

export const schema = new Schema({
	nodes: baseSchema.spec.nodes
		.update("list_item", listItem)
		.update("bullet_list", tightList("bullet_list"))
		.update("ordered_list", tightList("ordered_list"))
		.addBefore("code_block", "callout", callout)
		.append(tables),
	marks: baseSchema.spec.marks.append(extraMarks),
});

// ── Markdown → document ───────────────────────────────────────────────────

// Older notes write each empty paragraph as a line holding only `<br />`.
// With raw HTML off, markdown-it would show that as literal text, so this
// block rule reads such a line back as an empty paragraph.
function emptyLineRule(state, startLine, _endLine, silent) {
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	const line = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
	if (!/^<br\s*\/?>\s*$/i.test(line)) return false;
	if (silent) return true;
	state.push("paragraph_open", "p", 1).map = [startLine, startLine + 1];
	const inline = state.push("inline", "", 0);
	inline.content = "";
	inline.children = [];
	state.push("paragraph_close", "p", -1);
	state.line = startLine + 1;
	return true;
}

// Turns `- [ ] text` / `- [x] text` list items into task items: notes the
// `checked` state on the list_item token and strips the `[ ]` from its text.
function taskListRule(state) {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length - 2; i++) {
		if (tokens[i].type !== "list_item_open" || tokens[i + 1].type !== "paragraph_open") continue;
		const inline = tokens[i + 2];
		const m = /^\[([ xX])\](?:[ \t]+|$)/.exec(inline.content);
		const first = inline.children?.[0];
		if (!m || first?.type !== "text" || !first.content.startsWith(m[0].trimEnd())) continue;
		tokens[i].meta = { ...tokens[i].meta, checked: m[1] !== " " };
		inline.content = inline.content.slice(m[0].length);
		first.content = first.content.slice(m[0].length).replace(/^[ \t]+/, "");
	}
}

// A quote whose first line is `[!icon]` becomes a callout. Runs before the
// inline pass, so the marker is cut from the raw text.
function calloutRule(state) {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length - 2; i++) {
		if (tokens[i].type !== "blockquote_open" || tokens[i + 1].type !== "paragraph_open") continue;
		const inline = tokens[i + 2];
		const m = CALLOUT_MARK_RE.exec(inline.content);
		if (!m) continue;
		let depth = 0;
		let close = -1;
		for (let j = i + 1; j < tokens.length; j++) {
			if (tokens[j].type === "blockquote_open") depth++;
			else if (tokens[j].type === "blockquote_close" && depth-- === 0) {
				close = j;
				break;
			}
		}
		if (close < 0) continue;
		tokens[i].type = "callout_open";
		tokens[i].meta = { ...tokens[i].meta, icon: m[1] };
		tokens[close].type = "callout_close";
		inline.content = inline.content.slice(m[0].length);
		// The marker had a line to itself: drop the paragraph it leaves empty,
		// unless it's all the callout holds.
		if (!inline.content.trim() && close > i + 4) tokens.splice(i + 1, 3);
	}
}

// markdown-it puts a table cell's inline content straight inside th/td;
// wrap it in a paragraph so it fits the schema's `paragraph+` cells.
function tableCellParagraphRule(state) {
	const tokens = state.tokens;
	for (let i = tokens.length - 1; i > 0; i--) {
		if (tokens[i].type !== "inline" || !/^t[hd]_open$/.test(tokens[i - 1].type)) continue;
		tokens.splice(i + 1, 0, new state.Token("paragraph_close", "p", -1));
		tokens.splice(i, 0, new state.Token("paragraph_open", "p", 1));
	}
}

const cellAttrs = (tok) => ({ align: /text-align:\s*(\w+)/.exec(tok.attrGet("style") || "")?.[1] || null });

const tokenizer = MarkdownIt("default", { html: false, breaks: true, linkify: false })
	.use(markPlugin)
	.use(insPlugin);
tokenizer.block.ruler.before("paragraph", "empty_line", emptyLineRule, { alt: ["paragraph"] });
tokenizer.core.ruler.before("inline", "callout", calloutRule);
tokenizer.core.ruler.after("inline", "task_list", taskListRule);
tokenizer.core.ruler.push("table_cell_paragraph", tableCellParagraphRule);

const parser = new MarkdownParser(schema, tokenizer, {
	...defaultMarkdownParser.tokens,
	callout: { block: "callout", getAttrs: (tok) => ({ icon: tok.meta?.icon || "pencil" }) },
	list_item: { block: "list_item", getAttrs: (tok) => ({ checked: tok.meta?.checked ?? null }) },
	s: { mark: "strike" },
	mark: { mark: "highlight" },
	ins: { mark: "underline" },
	// A single newline inside a paragraph is a line break, the same as cards
	// show it (marked runs with `breaks: true`).
	softbreak: { node: "hard_break" },
	table: { block: "table" },
	thead: { ignore: true },
	tbody: { ignore: true },
	tr: { block: "table_row" },
	th: { block: "table_header", getAttrs: cellAttrs },
	td: { block: "table_cell", getAttrs: cellAttrs },
});

// Never let a parse failure open a note empty — saving would then wipe it.
// Fall back to the raw markdown as plain lines so nothing is lost.
export function parseMarkdown(markdown) {
	try {
		return parser.parse(normalizeTasks(markdown || ""));
	} catch (err) {
		console.warn("Note body could not be parsed as markdown; opening as plain text.", err);
		const lines = (markdown || "").split(/\r?\n/);
		return schema.node(
			"doc",
			null,
			lines.map((line) => schema.node("paragraph", null, line ? [schema.text(line)] : [])),
		);
	}
}

// ── Document → markdown ───────────────────────────────────────────────────

// One table cell as a single line of markdown: its paragraphs joined by a
// space (a GFM cell can't hold a line break), with `|` escaped.
function cellMarkdown(cell) {
	return serializer
		.serialize(cell)
		.split(/\\?\n+/)
		.map((line) => line.trim())
		.filter(Boolean)
		.join(" ")
		.replace(/(?<!\\)\|/g, "\\|");
}

const ALIGN_RULE = { left: ":---", center: ":---:", right: "---:" };

const serializer = new MarkdownSerializer(
	{
		...defaultMarkdownSerializer.nodes,
		bullet_list(state, node) {
			state.renderList(node, "  ", () => "- ");
		},
		paragraph(state, node, parent, index) {
			if (parent.type === schema.nodes.list_item && index === 0 && parent.attrs.checked != null) {
				state.write(parent.attrs.checked ? "[x] " : "[ ] ");
			}
			const inContainer = parent.type === schema.nodes.list_item || parent.type === schema.nodes.callout || parent.type.spec.tableRole;
			if (node.content.size === 0 && !inContainer) state.write("<br />");
			else state.renderInline(node);
			state.closeBlock(node);
		},
		callout(state, node) {
			state.wrapBlock("> ", null, node, () => {
				state.write(`[!${node.attrs.icon}]`);
				state.ensureNewLine();
				state.renderContent(node);
			});
		},
		table(state, node) {
			const rows = [];
			node.forEach((row) => {
				const cells = [];
				row.forEach((cell) => cells.push(cellMarkdown(cell)));
				rows.push(cells);
			});
			const width = Math.max(...rows.map((r) => r.length));
			const aligns = [];
			node.firstChild.forEach((cell) => aligns.push(ALIGN_RULE[cell.attrs.align] || "---"));
			while (aligns.length < width) aligns.push("---");
			const line = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
			for (const text of [line(rows[0]), line(aligns), ...rows.slice(1).map(line)]) {
				state.write(text);
				state.ensureNewLine();
			}
			state.closeBlock(node);
		},
	},
	{
		...defaultMarkdownSerializer.marks,
		strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
		highlight: { open: "==", close: "==", mixable: true, expelEnclosingWhitespace: true },
		underline: { open: "++", close: "++", mixable: true, expelEnclosingWhitespace: true },
	},
	// Typed `==` / `++` must stay text, not turn into a mark on the next load.
	{ escapeExtraCharacters: /==|\+\+/g },
);

export function serializeMarkdown(doc) {
	return serializer.serialize(doc);
}
