// The body editor's document model and its markdown round-trip: a
// ProseMirror schema (prosemirror-markdown's CommonMark schema plus task
// items, tables, strikethrough, highlight and underline) and the parser/serializer
// pair that turn a note's stored markdown into that document and back.
//
// The markdown this writes stays the same dialect notes have always been
// saved in, so cards (utils/markdown.js) and older notes keep working:
//   `==text==`   highlight      `++text++`   underline     `~~text~~` strike
//   `^text^`     superscript    `~text~`     subscript
//   `[1](#fn-1)` a footnote mark; its note is item 1 of the last numbered list
//   `a. item`    a lettered list (`A.` capitals); `i. item` Roman numerals (`I.`)
//   `- [ ] item` task item      `<br />`     an empty line (blank paragraph)
//   `![alt](data:... "caption")` images, kept as base64 data URLs; a
//                `{: .left}`, `{: .right}` or `{: .full}` and `width=40%` right
//                after one: its layout and size (models/picture-layout.js)
//   `| a | b |` GFM tables    ``` fenced code
//                An all-empty header row means the table has none; a
//                `{: .header-col .pin-row .pin-col}` line under a table
//                makes its first column a header and pins the headers;
//                the same line keeps merged cells and cell colors
//                (utils/table-layout.js): a merged cell's text sits in its
//                top-left spot, the spots it covers are left empty;
//                `smart=<code>` at its end makes it a smart table, its
//                columns typed (models/smart-table.js)
//   `> [!pencil]` a callout: a quote whose first line names its icon, a
//                Lucide icon name (kebab-case) or an emoji, and maybe its
//                color after a bar (`> [!info|blue]`, models/callouts.js)
//   `$x^2$`      LaTeX math in a line    `$$` … `$$` a block of math
//                (drawn by KaTeX, utils/tex.js); a `$` that would read as
//                math but was typed as text is saved escaped (`\$`)
//   ```mermaid    a canvas in the note (views/editor/canvas-block.js): a
//                fenced Mermaid flowchart or mind map, drawn as a little board
import MarkdownIt from "markdown-it";
import insPlugin from "markdown-it-ins";
import markPlugin from "markdown-it-mark";
import { calloutColorStyle, calloutMarker, parseCalloutMarker } from "./callouts.js";
import { cleanWidth, layoutMark, readMark } from "./picture-layout.js";
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, MarkdownSerializerState, schema as baseSchema } from "prosemirror-markdown";
import { Schema } from "prosemirror-model";
import { TableMap, tableNodes } from "prosemirror-tables";
import { Transform } from "prosemirror-transform";
import { checkboxText, decodeSmart, encodeSmart } from "./smart-table.js";
import { hasTableLayout, layoutAlign, layoutColor, mergeOwners, packTableCell, readTableLayout, TABLE_COLORS, TABLE_OPTIONS_RE, unpackTableCell } from "../utils/table-layout.js";
import { normalizeTasks } from "../utils/tasks.js";
import { tightenEmphasis } from "../utils/tight-emphasis.js";
import { listMarker, readLetterLists } from "../utils/letter-lists.js";
import { INLINE_MATH_RE } from "../utils/tex.js";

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
	// Raised and lowered text; a piece of text is one or the other, not both.
	sup: {
		excludes: "sup sub",
		parseDOM: [{ tag: "sup" }, { style: "vertical-align=super" }],
		toDOM: () => ["sup", 0],
	},
	sub: {
		excludes: "sup sub",
		parseDOM: [{ tag: "sub" }, { style: "vertical-align=sub" }],
		toDOM: () => ["sub", 0],
	},
};

// A callout: a tinted box with an icon (a Lucide name or an emoji) before
// its text, in a color (models/callouts.js). Saved as a quote whose first
// line is `[!icon]`, or `[!icon|color]` when it has a color.
const callout = {
	content: "block+",
	group: "block",
	defining: true,
	attrs: { icon: { default: "pencil" }, color: { default: "" } },
	parseDOM: [{ tag: "div.callout", getAttrs: (dom) => ({ icon: dom.getAttribute("data-icon") || "pencil", color: dom.getAttribute("data-color") || "" }) }],
	toDOM: (node) => ["div", { class: "callout", "data-icon": node.attrs.icon, ...(node.attrs.color ? { "data-color": node.attrs.color, style: calloutColorStyle(node.attrs.color) || null } : {}) }, 0],
};

/** `[!icon]` at the start of a quote's first line: the callout's icon. */
export const CALLOUT_MARK_RE = /^\[!([^\]\s]{1,40})\][ \t]*(?:\r?\n|$)/;

// LaTeX math. In a line, one piece the cursor steps over, its TeX in `tex`;
// as a block, a code-like block of TeX, typed straight in.
const mathInline = {
	group: "inline",
	inline: true,
	atom: true,
	attrs: { tex: { default: "" } },
	parseDOM: [{ tag: "span.math-inline", getAttrs: (dom) => ({ tex: dom.getAttribute("data-tex") || "" }) }],
	toDOM: (node) => ["span", { class: "math-inline", "data-tex": node.attrs.tex }, node.attrs.tex],
};
const mathBlock = {
	content: "text*",
	marks: "",
	group: "block",
	code: true,
	defining: true,
	parseDOM: [{ tag: "div.math-block", preserveWhitespace: "full" }],
	toDOM: () => ["div", { class: "math-block" }, ["pre", 0]],
};

// A canvas in the note: one piece, its Mermaid kept whole in `code`.
const canvasBlock = {
	attrs: { code: { default: "" } },
	group: "block",
	atom: true,
	selectable: true,
	draggable: false,
	parseDOM: [{ tag: "div.canvas-block", getAttrs: (dom) => ({ code: dom.dataset.code || "" }) }],
	toDOM: (node) => ["div", { class: "canvas-block", "data-code": node.attrs.code }],
};

// The editor supports Markdown blocks in a cell. Each still fits on one
// source line in a GFM table (utils/table-layout.js).
// `align` carries the column's `:---:` alignment through a round trip;
// `background` is the cell's color, one of TABLE_COLORS; `col` is a smart
// table's column setup, kept on its header row's cells (models/smart-table.js).
const tables = tableNodes({
	tableGroup: "block",
	cellContent: "(paragraph | heading | bullet_list | ordered_list | blockquote | callout | code_block | math_block | horizontal_rule)+",
	cellAttributes: {
		align: {
			default: null,
			getFromDOM: (dom) => dom.style.textAlign || null,
			setDOMAttr: (value, attrs) => {
				if (value) attrs.style = `${attrs.style || ""}text-align: ${value};`;
			},
		},
		background: {
			default: null,
			getFromDOM: (dom) => (TABLE_COLORS.includes(dom.getAttribute("data-color")) ? dom.getAttribute("data-color") : null),
			setDOMAttr: (value, attrs) => {
				if (value) attrs["data-color"] = value;
			},
		},
		col: { default: null, getFromDOM: () => null, setDOMAttr: () => {} },
	},
});

// Whether a table's header row and header column stay in view while it
// scrolls (styles: .table--pin-row / .table--pin-col). A smart table's
// columns are typed (`smart`); `icons` shows each type's icon in its header.
tables.table = {
	...tables.table,
	attrs: { pinRow: { default: false }, pinCol: { default: false }, smart: { default: false }, icons: { default: true }, full: { default: false } },
	parseDOM: [
		{
			tag: "table",
			getAttrs: (dom) => ({ pinRow: dom.classList.contains("table--pin-row"), pinCol: dom.classList.contains("table--pin-col") }),
		},
	],
	toDOM: (node) => {
		const cls = [node.attrs.pinRow && "table--pin-row", node.attrs.pinCol && "table--pin-col"].filter(Boolean).join(" ");
		return ["table", cls ? { class: cls } : {}, ["tbody", 0]];
	},
};


// Lists made in the editor start tight (no blank line between items when
// saved); a loose list read from markdown keeps its own `tight: false`.
const tightList = (name) => {
	const spec = baseSchema.spec.nodes.get(name);
	return { ...spec, attrs: { ...spec.attrs, tight: { default: true } } };
};

// A numbered list counts in numbers, letters or Roman numerals: `kind` is
// null (1, 2, 3), "lower-alpha" (a, b, c), "upper-alpha" (A, B, C),
// "lower-roman" (i, ii, iii) or "upper-roman" (I, II, III).
export const LIST_KINDS = ["lower-alpha", "upper-alpha", "lower-roman", "upper-roman"];
const OL_TYPE = { "lower-alpha": "a", "upper-alpha": "A", "lower-roman": "i", "upper-roman": "I" };
const orderedList = (() => {
	const spec = tightList("ordered_list");
	return {
		...spec,
		attrs: { ...spec.attrs, kind: { default: null } },
		parseDOM: [
			{
				tag: "ol",
				getAttrs: (dom) => {
					const type = dom.getAttribute("type");
					const kind = LIST_KINDS.includes(dom.dataset.kind) ? dom.dataset.kind : Object.keys(OL_TYPE).find((k) => OL_TYPE[k] === type) || null;
					return { order: dom.hasAttribute("start") ? +dom.getAttribute("start") : 1, tight: true, kind };
				},
			},
		],
		toDOM: (node) => {
			const attrs = {};
			if (node.attrs.order !== 1) attrs.start = node.attrs.order;
			if (node.attrs.kind) {
				attrs.type = OL_TYPE[node.attrs.kind];
				attrs["data-kind"] = node.attrs.kind;
			}
			return ["ol", attrs, 0];
		},
	};
})();

// A picture: full width, or at the left or right with the words beside it
// (`layout`; "" is as it always was, at its own size in the middle), and its
// width as a percent of its column (`width`, dragged by its corner; null: its own).
const baseImage = baseSchema.spec.nodes.get("image");
const image = {
	...baseImage,
	attrs: { ...baseImage.attrs, layout: { default: "" }, width: { default: null } },
	parseDOM: [{ tag: "img[src]", getAttrs: (dom) => ({ src: dom.getAttribute("src"), title: dom.getAttribute("title"), alt: dom.getAttribute("alt"), layout: dom.getAttribute("data-layout") || "", width: cleanWidth(dom.getAttribute("data-width")) }) }],
	toDOM: (node) => ["img", { src: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title, ...(node.attrs.layout ? { "data-layout": node.attrs.layout } : {}), ...(node.attrs.width ? { "data-width": String(node.attrs.width) } : {}) }],
};

export const schema = new Schema({
	nodes: baseSchema.spec.nodes
		.update("image", image)
		.update("list_item", listItem)
		.update("bullet_list", tightList("bullet_list"))
		.update("ordered_list", orderedList)
		.addBefore("code_block", "callout", callout)
		.addBefore("code_block", "math_block", mathBlock)
		.addBefore("code_block", "canvas_block", canvasBlock)
		.append(tables)
		.append({ math_inline: mathInline }),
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
		tokens[i].meta = { ...tokens[i].meta, ...parseCalloutMarker(m[1]) };
		tokens[close].type = "callout_close";
		inline.content = inline.content.slice(m[0].length);
		// The marker had a line to itself: drop the paragraph it leaves empty,
		// unless it's all the callout holds.
		if (!inline.content.trim() && close > i + 4) tokens.splice(i + 1, 3);
	}
}

// A table's options: an all-empty header row is no header row; the
// `{: …}` line under it marks a header column and pinned headers.
function tableOptionsRule(state) {
	const tokens = state.tokens;
	// Every table's option names, in document order, for applyTableLayouts.
	const layouts = (state.env.tableLayouts = []);
	// Each table's smart setup (or null), in the same order.
	const smarts = (state.env.tableSmarts = []);
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].type !== "table_open") continue;
		const layout = [];
		layouts.push(layout);
		smarts.push(null);
		let close = i + 1;
		while (close < tokens.length && tokens[close].type !== "table_close") close++;
		if (close >= tokens.length) break;
		const theadOpen = tokens.findIndex((t, k) => k > i && k < close && t.type === "thead_open");
		const theadClose = tokens.findIndex((t, k) => k > i && k < close && t.type === "thead_close");
		if (theadOpen > 0 && theadClose > theadOpen) {
			const cells = tokens.slice(theadOpen, theadClose).filter((t) => t.type === "inline");
			if (cells.length && cells.every((t) => !t.content.trim())) {
				tokens.splice(theadOpen, theadClose - theadOpen + 1);
				close -= theadClose - theadOpen + 1;
			}
		}
		const opts = tokens[close + 2]?.type === "inline" && tokens[close + 1].type === "paragraph_open" ? TABLE_OPTIONS_RE.exec(tokens[close + 2].content.trim()) : null;
		if (!opts) continue;
		const names = opts[1].split(/\s+/).filter(Boolean);
		layout.push(...names);
		if (opts[2]) smarts[smarts.length - 1] = decodeSmart(opts[2]);
		const has = (n) => names.includes(`.${n}`);
		tokens[i].meta = { ...tokens[i].meta, pinRow: has("pin-row"), pinCol: has("pin-col"), full: has("full") };
		tokens.splice(close + 1, 3);
		if (!has("header-col")) continue;
		// The first cell of every row in the body becomes a header cell.
		let inBody = false;
		let first = false;
		for (let k = i; k < close; k++) {
			const t = tokens[k];
			if (t.type === "tbody_open") inBody = true;
			else if (t.type === "tr_open") first = inBody;
			else if (t.type === "td_open" && first) {
				t.type = "th_open";
				t.tag = "th";
			} else if (t.type === "td_close" && first) {
				t.type = "th_close";
				t.tag = "th";
				first = false;
			}
		}
	}
}

const CELL_BLOCK_TOKENS = new Set(["paragraph_open", "heading_open", "bullet_list_open", "ordered_list_open", "blockquote_open", "callout_open", "fence", "code_block", "math_block", "hr"]);

// Ordinary GFM cells are inline. A cell saved with multiple blocks is parsed
// as Markdown in its own context, then placed between the cell tokens.
function tableCellParagraphRule(state) {
	const tokens = state.tokens;
	for (let i = tokens.length - 1; i > 0; i--) {
		if (tokens[i].type !== "inline" || !/^t[hd]_open$/.test(tokens[i - 1].type)) continue;
		const markdown = !state.env.inCell ? unpackTableCell(tokens[i].content) : null;
		if (markdown !== null) {
			const { text, kinds } = readLetterLists(normalizeTasks(markdown));
			const inner = state.md.parse(text, { inCell: true, listKinds: kinds });
			const fits = inner.length && inner.every((token) => token.type !== "table_open" && (token.level !== 0 || token.nesting === -1 || CELL_BLOCK_TOKENS.has(token.type)));
			if (fits) {
				tokens.splice(i, 1, ...inner);
				continue;
			}
		}
		tokens.splice(i + 1, 0, new state.Token("paragraph_close", "p", -1));
		tokens.splice(i, 0, new state.Token("paragraph_open", "p", 1));
	}
}

// `^raised^` and `~lowered~`: one character for each, so `~~strike~~`
// stays a strike. The text inside can't start or end with a space, or run
// over a line.
function raisedRule(ch, name) {
	const code = ch.charCodeAt(0);
	return (state, silent) => {
		const { src, pos: start, posMax: max } = state;
		if (src.charCodeAt(start) !== code || src.charCodeAt(start + 1) === code || start + 2 > max) return false;
		if (/\s/.test(src[start + 1] || "")) return false;
		let end = start + 1;
		while (end < max) {
			const c = src.charCodeAt(end);
			if (c === 0x0a) return false;
			if (c === 0x5c) {
				end += 2; // a backslash escapes the next character
				continue;
			}
			if (c === code) break;
			end++;
		}
		if (end >= max || src.charCodeAt(end + 1) === code || src.charCodeAt(end - 1) === code) return false;
		if (/\s/.test(src[end - 1])) return false;
		if (silent) return true;
		state.posMax = end;
		state.pos = start + 1;
		state.push(`${name}_open`, name, 1).markup = ch;
		state.md.inline.tokenize(state);
		state.push(`${name}_close`, name, -1).markup = ch;
		state.pos = end + 1;
		state.posMax = max;
		return true;
	};
}

// `$x^2$` in a line (INLINE_MATH_RE). A `$$` in the middle of a line stays text.
function inlineMathRule(state, silent) {
	const { src, pos } = state;
	if (src.charCodeAt(pos) !== 0x24 || src.charCodeAt(pos + 1) === 0x24) return false;
	if (pos > 0 && src.charCodeAt(pos - 1) === 0x24) return false;
	const m = INLINE_MATH_RE.exec(src.slice(pos, state.posMax));
	if (!m) return false;
	if (!silent) state.push("math_inline", "math", 0).content = m[1];
	state.pos += m[0].length;
	return true;
}

// `$$` at the start of a line starts a block of math, up to the line that
// ends with `$$` (or `$$x$$` all on one line).
function blockMathRule(state, startLine, endLine, silent) {
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	const first = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
	if (!first.startsWith("$$")) return false;
	const rest = first.slice(2).trimEnd();
	const lines = [];
	let line = startLine;
	let closed = false;
	if (rest.length >= 2 && rest.endsWith("$$")) {
		lines.push(rest.slice(0, -2));
		closed = true;
	} else {
		if (rest.trim()) lines.push(rest);
		while (++line < endLine) {
			const start = state.bMarks[line] + state.tShift[line];
			// A line less indented than the block ends it (it's out of the list item).
			if (state.sCount[line] < state.blkIndent && start < state.eMarks[line]) break;
			const text = state.src.slice(state.bMarks[line] + Math.min(state.tShift[line], state.blkIndent), state.eMarks[line]).trimEnd();
			if (text.endsWith("$$")) {
				if (text.slice(0, -2).trim()) lines.push(text.slice(0, -2));
				closed = true;
				break;
			}
			lines.push(text);
		}
	}
	if (!closed) return false;
	if (silent) return true;
	const tok = state.push("math_block", "math", 0);
	tok.block = true;
	tok.content = lines.join("\n").trim();
	tok.map = [startLine, line + 1];
	state.line = line + 1;
	return true;
}

// Marks each numbered list that began as `a.` / `i.` lines with its kind.
function letterListRule(state) {
	const kinds = state.env.listKinds;
	if (!kinds?.size) return;
	for (const tok of state.tokens) {
		if (tok.type !== "ordered_list_open" || !tok.map) continue;
		const kind = kinds.get(tok.map[0]);
		if (kind) tok.meta = { ...tok.meta, kind };
	}
}

// `{: .left width=40%}` right after a picture: its layout and width. Taken off the words after it.
function pictureLayoutRule(state) {
	for (const block of state.tokens) {
		if (block.type !== "inline" || !block.children) continue;
		const kids = block.children;
		for (let i = 0; i < kids.length - 1; i++) {
			if (kids[i].type !== "image" || kids[i + 1].type !== "text") continue;
			const mark = readMark(kids[i + 1].content);
			if (!mark) continue;
			kids[i].meta = { ...kids[i].meta, layout: mark.layout, width: mark.width };
			kids[i + 1].content = kids[i + 1].content.slice(mark.length);
		}
	}
}

const cellAttrs = (tok) => ({ align: /text-align:\s*(\w+)/.exec(tok.attrGet("style") || "")?.[1] || null });

const tokenizer = MarkdownIt("default", { html: false, breaks: true, linkify: false })
	.use(markPlugin)
	.use(insPlugin);
tokenizer.block.ruler.before("paragraph", "empty_line", emptyLineRule, { alt: ["paragraph"] });
tokenizer.core.ruler.before("inline", "callout", calloutRule);
tokenizer.core.ruler.after("inline", "task_list", taskListRule);
tokenizer.core.ruler.after("task_list", "table_options", tableOptionsRule);
tokenizer.core.ruler.after("table_options", "picture_layout", pictureLayoutRule);
tokenizer.core.ruler.push("table_cell_paragraph", tableCellParagraphRule);
tokenizer.core.ruler.after("block", "letter_lists", letterListRule);
tokenizer.inline.ruler.after("emphasis", "sup", raisedRule("^", "sup"));
tokenizer.inline.ruler.after("emphasis", "sub", raisedRule("~", "sub"));
tokenizer.inline.ruler.after("escape", "math_inline", inlineMathRule);
// A ```mermaid fence is a canvas, not code.
tokenizer.core.ruler.push("canvas_block", (state) => {
	for (const tok of state.tokens) if (tok.type === "fence" && /^mermaid\b/i.test(tok.info.trim())) tok.type = "canvas_block";
});
tokenizer.block.ruler.before("fence", "math_block", blockMathRule, { alt: ["paragraph", "reference", "blockquote", "list"] });

const parser = new MarkdownParser(schema, tokenizer, {
	...defaultMarkdownParser.tokens,
	image: { node: "image", getAttrs: (tok) => ({ ...defaultMarkdownParser.tokens.image.getAttrs(tok), layout: tok.meta?.layout || "", width: tok.meta?.width ?? null }) },
	callout: { block: "callout", getAttrs: (tok) => ({ icon: tok.meta?.icon || "pencil", color: tok.meta?.color || "" }) },
	list_item: { block: "list_item", getAttrs: (tok) => ({ checked: tok.meta?.checked ?? null }) },
	s: { mark: "strike" },
	mark: { mark: "highlight" },
	ins: { mark: "underline" },
	sup: { mark: "sup" },
	sub: { mark: "sub" },
	math_inline: { node: "math_inline", getAttrs: (tok) => ({ tex: tok.content }) },
	math_block: { block: "math_block", noCloseToken: true },
	canvas_block: { node: "canvas_block", getAttrs: (tok) => ({ code: tok.content.replace(/\n+$/, "") }) },
	ordered_list: {
		block: "ordered_list",
		getAttrs: (tok, tokens, i) => ({ ...defaultMarkdownParser.tokens.ordered_list.getAttrs(tok, tokens, i), kind: tok.meta?.kind || null }),
	},
	// A single newline inside a paragraph is a line break, the same as cards
	// show it (marked runs with `breaks: true`).
	softbreak: { node: "hard_break" },
	table: { block: "table", getAttrs: (tok) => ({ pinRow: !!tok.meta?.pinRow, pinCol: !!tok.meta?.pinCol, full: !!tok.meta?.full }) },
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
		// "*words *" reads as emphasis, and is saved back tight (utils/tight-emphasis.js).
		const { text, kinds } = readLetterLists(tightenEmphasis(normalizeTasks(markdown || "")));
		const env = { listKinds: kinds };
		const doc = parser.parse(text, env);
		return applyTableLayouts(doc, env.tableLayouts || [], env.tableSmarts || []);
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

/** Changes only the addressed cell in the source, using the table parser's row positions. */
export function setSmartCheckboxInMarkdown(markdown, tableIndex, row, column, checked) {
	const { text, kinds } = readLetterLists(normalizeTasks(markdown));
	const env = { listKinds: kinds };
	const tokens = tokenizer.parse(text, env);
	const tables = [];
	let tableNumber = 0;
	tokens.forEach((token, index) => {
		if (token.type !== "table_open") return;
		const smart = env.tableSmarts[tableNumber++];
		if (smart && tokens[index + 1]?.type === "thead_open") tables.push({ index, smart });
	});
	const table = tables[tableIndex];
	const col = table?.smart.cols[column];
	if (col?.type !== "checkbox") return null;
	const end = tokens.findIndex((token, i) => i > table.index && token.type === "table_close");
	const rows = tokens.slice(table.index, end).filter((token) => token.type === "tr_open");
	const line = rows[row + 1]?.map?.[0];
	if (line === undefined) return null;
	// Separate line endings so only the selected cell changes, even in imported notes.
	const lines = markdown.split(/(\r\n|\r|\n)/);
	const prefix = /^(?:[ \t]*>[ \t]?)*[ \t]*\|?/.exec(lines[line * 2])[0];
	const cells = lines[line * 2].slice(prefix.length).split(/(?<!\\)\|/);
	const last = cells.length > 1 && !cells.at(-1).trim() ? `|${cells.pop()}` : "";
	while (cells.length <= column) cells.push("  ");
	const mark = checkboxText(checked);
	const cell = cells[column];
	const bracket = /^(\s*\\?\[)[ xX✓](\\?\]\s*)$/.exec(cell);
	cells[column] = bracket ? `${bracket[1]}${mark[1]}${bracket[2]}` : cell.trim() ? cell.replace(/\S.*\S|\S/, `\\[${mark[1]}\\]`) : ` \\[${mark[1]}\\] `;
	lines[line * 2] = prefix + cells.join("|") + last;
	return { body: lines.join(""), column: col };
}

// Markdown tables are plain grids: this merges the cells and colors them as
// the line under each table says. A merged cell keeps any text written in
// the cells it covers.
function applyTableLayouts(doc, layouts, smarts = []) {
	const found = [];
	doc.descendants((node, pos) => {
		if (node.type !== schema.nodes.table) return true;
		found.push({ node, pos, layout: readTableLayout(layouts[found.length] || []), smart: smarts[found.length] || null });
		return false;
	});
	const tr = new Transform(doc);
	for (const { pos, layout, smart, node: read } of found.reverse()) {
		let node = read;
		if (smart && tableHeaders(node).headerRow) {
			// A smart table: each header cell keeps its column's setup.
			const head = node.child(0);
			const cells = [];
			head.forEach((cell, _o, c) => cells.push(cell.type.create({ ...cell.attrs, col: smart.cols[c] || { type: "text" } }, cell.content)));
			const rows = [head.type.create(head.attrs, cells)];
			for (let r = 1; r < node.childCount; r++) rows.push(node.child(r));
			node = node.type.create({ ...node.attrs, smart: true, icons: smart.icons }, rows);
			if (!hasTableLayout(layout)) {
				tr.replaceWith(pos, pos + read.nodeSize, node);
				continue;
			}
		}
		if (!hasTableLayout(layout)) continue;
		const grid = [];
		node.forEach((row) => {
			const line = [];
			row.forEach((cell) => line.push(cell));
			grid.push(line);
		});
		const height = grid.length;
		const width = Math.max(...grid.map((line) => line.length));
		const owner = mergeOwners(layout, height, width);
		const newRows = grid.map((line, r) => {
			const out = [];
			for (let c = 0; c < width; c++) {
				const span = owner[r][c];
				if (span && (span.r !== r || span.c !== c)) continue;
				const h = span ? span.h : 1;
				const w = span ? span.w : 1;
				const cell = line[c] || schema.nodes.table_cell.createAndFill();
				let content = cell.content;
				// The covered cells' text, if any, joins the merged cell.
				for (let y = r; y < r + h; y++)
					for (let x = c; x < c + w; x++) {
						const other = (y !== r || x !== c) && grid[y][x];
						if (other && other.textContent.trim()) content = content.append(other.content);
					}
				// A column's dragged width, on every cell in it (prosemirror-tables keeps one per spot it covers).
				const widths = Array.from({ length: w }, (_, k) => layout.widths[c + k] || 0);
				const colwidth = widths.some(Boolean) ? widths : null;
				out.push(cell.type.create({ ...cell.attrs, colspan: w, rowspan: h, background: layoutColor(layout, r, c, h, w), colwidth, align: layoutAlign(layout, r, c, cell.attrs.align) }, content));
			}
			return node.child(r).type.create(node.child(r).attrs, out);
		});
		tr.replaceWith(pos, pos + read.nodeSize, node.type.create(node.attrs, newRows));
	}
	return tr.doc;
}

// ── Document → markdown ───────────────────────────────────────────────────

// prosemirror-markdown (1.13) asks "is the text so far at a blank line?" by
// reading the end of everything written so far, once for every block. The text
// is built by adding to it, and reading its end makes the browser copy it all
// into one piece first: on a long note that is the square of its length, and
// pasting a few thousand lines froze the editor for seconds on a phone. These
// are the library's own writers, the same apart from keeping the last two
// characters written (`tail`), so nothing has to read the whole text back.
// Should anything else change `out`, its length no longer matches and the
// library's own check is used.
const SerializerState = MarkdownSerializerState.prototype;
function put(state, s) {
	if (!s) return;
	state.out += s;
	state.tail = s.length >= 2 ? s.slice(-2) : (state.tail || "").slice(-1) + s;
	state.tailAt = state.out.length;
}
const tailKnown = (state) => state.tailAt === state.out.length && state.out.length > 0;
SerializerState.atBlank = function atBlank() {
	if (!this.out.length) return true;
	return tailKnown(this) ? this.tail.endsWith("\n") : /(^|\n)$/.test(this.out);
};
SerializerState.ensureNewLine = function ensureNewLine() {
	if (!this.atBlank()) put(this, "\n");
};
SerializerState.flushClose = function flushClose(size = 2) {
	if (!this.closed) return;
	if (!this.atBlank()) put(this, "\n");
	if (size > 1) {
		let delimMin = this.delim;
		const trim = /\s+$/.exec(delimMin);
		if (trim) delimMin = delimMin.slice(0, delimMin.length - trim[0].length);
		for (let i = 1; i < size; i++) put(this, delimMin + "\n");
	}
	this.closed = null;
};
SerializerState.write = function write(content) {
	this.flushClose();
	if (this.delim && this.atBlank()) put(this, this.delim);
	if (content) put(this, content);
};
SerializerState.text = function text(words, escape = true) {
	const lines = words.split("\n");
	for (let i = 0; i < lines.length; i++) {
		this.write();
		// Escape exclamation marks in front of links
		if (!escape && lines[i][0] == "[") {
			const bang = tailKnown(this) ? /(^|[^\\])!$/.test(this.tail) : /(^|[^\\])!$/.test(this.out);
			if (bang) {
				this.out = this.out.slice(0, this.out.length - 1);
				put(this, "\\!");
			}
		}
		put(this, escape ? this.esc(lines[i], this.atBlockStart) : lines[i]);
		if (i != lines.length - 1) put(this, "\n");
	}
};

// Keep standard inline Markdown for single-line cells. Pack longer content
// with its block boundaries and indentation intact.
function cellMarkdown(cell) {
	const markdown = serializer.serialize(cell).trim();
	if (cell.childCount > 1 || cell.firstChild.type !== schema.nodes.paragraph || markdown.includes("\n")) return packTableCell(markdown);
	return markdown.replace(/(?<!\\)\|/g, "\\|");
}

const ALIGN_RULE = { left: ":---", center: ":---:", right: "---:" };

const serializer = new MarkdownSerializer(
	{
		...defaultMarkdownSerializer.nodes,
		image(state, node, parent, index) {
			defaultMarkdownSerializer.nodes.image(state, node, parent, index);
			state.write(layoutMark(node.attrs.layout, node.attrs.width));
		},
		bullet_list(state, node) {
			state.renderList(node, "  ", () => "- ");
		},
		// `1.`, or `a.` / `i.` for a lettered or Roman list, lined up so the
		// text of every item starts in the same column.
		ordered_list(state, node) {
			const start = node.attrs.order ?? 1;
			const kind = node.attrs.kind;
			const marks = Array.from({ length: node.childCount }, (_, i) => listMarker(kind, start + i));
			const maxW = Math.max(...marks.map((m) => m.length));
			const space = state.repeat(" ", maxW + 2);
			state.renderList(node, space, (i) => {
				const m = marks[i];
				if (!kind) return state.repeat(" ", maxW - m.length) + m + ". ";
				// Letters pad after the dot (at most four spaces, or it reads as code).
				return `${m}.${state.repeat(" ", Math.min(4, maxW - m.length + 1))}`;
			});
		},
		paragraph(state, node, parent, index) {
			if (parent.type === schema.nodes.list_item && index === 0 && parent.attrs.checked != null) {
				state.write(parent.attrs.checked ? "[x] " : "[ ] ");
			}
			const inContainer = parent.type === schema.nodes.list_item || parent.type === schema.nodes.callout || parent.type.spec.tableRole;
			// A blank line between a table cell's paragraphs is kept too; a cell that is only one empty paragraph stays empty.
			const blankInCell = !!parent.type.spec.tableRole && parent.childCount > 1;
			if (node.content.size === 0 && (!inContainer || blankInCell)) state.write("<br />");
			else state.renderInline(node);
			state.closeBlock(node);
		},
		math_block(state, node) {
			state.write("$$\n");
			state.text(node.textContent, false);
			state.ensureNewLine();
			state.write("$$");
			state.closeBlock(node);
		},
		canvas_block(state, node) {
			// A fence longer than any run of backticks inside, so the code can't close it early.
			const ticks = Math.max(2, ...(node.attrs.code.match(/`+/g) || []).map((t) => t.length)) + 1;
			const fence = "`".repeat(ticks);
			state.write(`${fence}mermaid\n`);
			state.text(node.attrs.code.replace(/\n+$/, ""), false);
			state.ensureNewLine();
			state.write(fence);
			state.closeBlock(node);
		},
		math_inline(state, node) {
			state.write(`$${node.attrs.tex}$`);
		},
		callout(state, node) {
			state.wrapBlock("> ", null, node, () => {
				state.write(`[!${calloutMarker(node.attrs.icon, node.attrs.color)}]`);
				state.ensureNewLine();
				state.renderContent(node);
			});
		},
		table(state, node) {
			// One entry per spot of the grid: a merged cell's text sits in its
			// top-left spot and the spots it covers stay empty.
			const map = TableMap.get(node);
			const { width, height } = map;
			const rows = [];
			const aligns = [];
			const merges = [];
			const colors = [];
			const widths = Array(width).fill(0);
			// Each spot's alignment, for the column's `:---:` and the rows and cells that differ.
			const sits = [];
			const anchors = [];
			for (let r = 0; r < height; r++) {
				const line = [];
				const tint = [];
				const sit = [];
				for (let c = 0; c < width; c++) {
					const pos = map.map[r * width + c];
					const cell = node.nodeAt(pos);
					const rect = map.findCell(pos);
					const anchor = rect.top === r && rect.left === c;
					line.push(anchor ? cellMarkdown(cell) : "");
					tint.push(cell.attrs.background || null);
					sit.push(cell.attrs.align || null);
					if (!widths[c] && cell.attrs.colwidth) widths[c] = Math.round(cell.attrs.colwidth[c - rect.left] || 0);
					if (!anchor) continue;
					anchors.push({ r, c, rect, color: cell.attrs.background });
					if (rect.bottom - rect.top > 1 || rect.right - rect.left > 1) merges.push(`.merge-${r}-${c}-${rect.bottom - rect.top}-${rect.right - rect.left}`);
				}
				rows.push(line);
				colors.push(tint);
				sits.push(sit);
			}
			// A row or column all of one color is written once; any other
			// colored cell on its own.
			const same = (list) => (list[0] && list.every((x) => x === list[0]) ? list[0] : null);
			const rowColor = colors.map(same);
			const colColor = Array.from({ length: width }, (_, c) => same(colors.map((tint) => tint[c])));
			const tints = [...rowColor.map((x, r) => x && `.row-${r}-${x}`), ...colColor.map((x, c) => x && `.col-${c}-${x}`)].filter(Boolean);
			for (const { r, c, rect, color } of anchors) {
				if (!color) continue;
				let covered = false;
				for (let y = rect.top; y < rect.bottom; y++) if (rowColor[y]) covered = true;
				for (let x = rect.left; x < rect.right; x++) if (colColor[x]) covered = true;
				if (!covered) tints.push(`.cell-${r}-${c}-${color}`);
			}
			// A column all one way is the Markdown's own `:---:`; a row all one way (over the
			// columns that have none) is `.alrow-R-center`; any other cell, `.al-R-C-right`.
			const colAlign = Array.from({ length: width }, (_, c) => same(sits.map((sit) => sit[c])));
			for (let c = 0; c < width; c++) aligns.push(ALIGN_RULE[colAlign[c]] || "---");
			const rowAlign = sits.map((sit) => same(sit.filter((_, c) => !colAlign[c])));
			const sitMarks = rowAlign.map((x, r) => x && `.alrow-${r}-${x}`).filter(Boolean);
			for (const { r, c } of anchors) {
				const actual = sits[r][c];
				if (actual !== (colAlign[c] || rowAlign[r] || null)) sitMarks.push(`.al-${r}-${c}-${actual || "left"}`);
			}
			const line = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
			const { headerRow, headerCol } = tableHeaders(node);
			// GFM always has a header row: a table without one gets an empty one.
			const lines = headerRow ? [line(rows[0]), line(aligns), ...rows.slice(1).map(line)] : [line([]), line(aligns), ...rows.map(line)];
			for (const text of lines) {
				state.write(text);
				state.ensureNewLine();
			}
			const opts = [headerCol && ".header-col", headerRow && node.attrs.pinRow && ".pin-row", headerCol && node.attrs.pinCol && ".pin-col", node.attrs.full && ".full", ...merges, ...tints, ...sitMarks, ...widths.map((w, c) => w && `.w-${c}-${w}`)].filter(Boolean);
			if (node.attrs.smart && headerRow) {
				// One setup per grid column: a header cell merged across two gives both its setup.
				const cols = Array.from({ length: width }, (_, c) => node.nodeAt(map.map[c]).attrs.col || { type: "text" });
				opts.push(`smart=${encodeSmart({ icons: node.attrs.icons, cols })}`);
			}
			if (opts.length) {
				state.write("\n");
				state.write(`{: ${opts.join(" ")}}`);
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
		sup: { open: "^", close: "^", mixable: true, expelEnclosingWhitespace: true },
		sub: { open: "~", close: "~", mixable: true, expelEnclosingWhitespace: true },
	},
	// Typed `==`, `++` and `^` must stay text, not turn into a mark on the next load.
	{ escapeExtraCharacters: /==|\+\+|\^/g },
);

// A paragraph that starts "a. " or "iv. " as text (not a list) keeps its dot
// escaped, so it isn't read back as a lettered list.
const baseEsc = MarkdownSerializerState.prototype.esc;
const TEXT_MATH_RE = new RegExp(INLINE_MATH_RE.source.slice(1), "g");
MarkdownSerializerState.prototype.esc = function (str, startOfLine = false) {
	let out = baseEsc.call(this, str, startOfLine);
	if (startOfLine) out = out.replace(/^(\s*(?:[a-zA-Z]{1,2}|[ivxlcdmIVXLCDM]{1,7}))\.(\s)/, "$1\\.$2");
	// Dollars typed as text that would read back as math (`$5 and 6$`), or a
	// `$$` that would start a block of it, keep a backslash before them.
	out = out.replace(TEXT_MATH_RE, (m) => `\\$${m.slice(1, -1)}\\$`);
	if (startOfLine) out = out.replace(/^(\s*)\$\$/, "$1\\$\\$");
	// A `[[link]]` to another card is saved as typed, so the text outside the
	// app (the API, a backup) still reads as a link. `[[a]](url)` keeps its
	// escapes: without them it would read back as a link to url.
	out = out.replace(/\\\[\\\[((?:\\.|[^\\[\]\n])+?)\\\]\\\](?!\()/g, "[[$1]]");
	return out;
};

/** Whether a table's first row, and its first column (below a header row), are header cells. */
export function tableHeaders(table) {
	// Read off the grid, so a merged cell counts for every row and column it covers.
	const header = schema.nodes.table_header;
	const map = TableMap.get(table);
	const isHeader = (r, c) => table.nodeAt(map.map[r * map.width + c]).type === header;
	if (!map.width || !map.height) return { headerRow: false, headerCol: false };
	let headerRow = true;
	for (let c = 0; c < map.width; c++) if (!isHeader(0, c)) headerRow = false;
	let headerCol = map.height > (headerRow ? 1 : 0);
	for (let r = headerRow ? 1 : 0; r < map.height; r++) if (!isHeader(r, 0)) headerCol = false;
	return { headerRow, headerCol };
}

export function serializeMarkdown(doc) {
	return serializer.serialize(doc);
}
