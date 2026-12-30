// The note body editor: a WYSIWYG markdown editor built directly on
// ProseMirror. Images are stored as base64 data URLs (there is no server to
// host them); text styles cover bold, italic, strike, underline, highlight,
// code, links, headings, lists, task lists, quotes, code blocks, tables and
// LaTeX math (math.js) and canvases kept as Mermaid (canvas-block.js).
//
// The document model and the markdown it reads and writes live in
// models/markdown-schema.js; the floating selection toolbar, link tooltip, slash
// menu live in menus.js, the table handles and menus in table-controls.js.
import { report } from "../../models/problems.js";
import "prosemirror-view/style/prosemirror.css";
import "prosemirror-gapcursor/style/gapcursor.css";
import "prosemirror-tables/style/tables.css";
import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark } from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem } from "prosemirror-schema-list";
import { EditorState, NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import { MAX_WIDTH, MIN_WIDTH, cleanWidth } from "../../models/picture-layout.js";
import { CellSelection, columnResizing, goToNextCell } from "prosemirror-tables";
import { findWrapping } from "prosemirror-transform";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { parseMarkdown, schema, serializeMarkdown } from "../../models/markdown-schema.js";
import { readMarker } from "../../utils/letter-lists.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { hasTaskLines } from "../../utils/tasks.js";
import { looksLikeMarkdown, richHtml } from "../../utils/markdown-paste.js";
import { codeCopyButton } from "../code-copy.js";
import { squareCheckIcon, squareIcon } from "../icons/lucide.js";
import { iconSVG, iconSVGNow } from "../icons/lucide-set.js";
import { openIconPicker } from "./icon-picker.js";
import { calloutColorStyle, parseCalloutMarker } from "../../models/callouts.js";
import { colorSwatchPlugin } from "./color-swatch.js";
import { applyBlock } from "./block-switch.js";
import { addLineAfter, addSpaceAfterCode, lineAfterRule } from "./line-after.js";
import { findPlugin } from "./find.js";
import { footnotePlugin, insertFootnote } from "./footnote.js";
import { mathGhostPlugin } from "./math-ghost.js";
import { CanvasBlockView } from "./canvas-block.js";
import { blockMathRule, enterBlockMath, inlineMathRule, insertInlineMath, MathBlockView, mathEditingPlugin, MathInlineView, unwrapInlineMath } from "./math.js";
import { menusPlugin } from "./menus.js";
import { tableControlsPlugin } from "./table-controls.js";
import { CELL_MIN, TableView } from "./smart-table-view.js";
import { smartTablePlugin } from "./smart-table.js";
import { timecodesPlugin } from "./timecodes.js";
import { tableTouchResizePlugin } from "./table-touch-resize.js";
import { tableTouchSelectPlugin } from "./table-touch-select.js";
import { tableClipboardPlugin } from "./table-clipboard.js";
import { tableEditingPlugin, tableSpanPlugin } from "./table-span-select.js";
import { COLUMN_MIN, tableWidthsPlugin } from "./table-widths.js";
import { wikilinkPlugin } from "./wikilinks.js";

const { nodes, marks } = schema;

// ── Commands ──────────────────────────────────────────────────────────────

// Turns the current line into a task item, or a task item back into a plain
// list item. Outside a list, wraps the line in a new bullet list first.
export function toggleTaskItem(state, dispatch) {
	const { $from } = state.selection;
	for (let d = $from.depth; d > 0; d--) {
		const node = $from.node(d);
		if (node.type !== nodes.list_item) continue;
		if (dispatch) {
			const checked = node.attrs.checked == null ? false : null;
			dispatch(state.tr.setNodeMarkup($from.before(d), null, { ...node.attrs, checked }).scrollIntoView());
		}
		return true;
	}
	const range = $from.blockRange();
	const wrapping = range && findWrapping(range, nodes.bullet_list);
	if (!wrapping) return false;
	if (dispatch) {
		const wrappers = wrapping.map((w) => (w.type === nodes.list_item ? { type: w.type, attrs: { checked: false } } : w));
		dispatch(state.tr.wrap(range, wrappers).scrollIntoView());
	}
	return true;
}

// Enter in a task item starts a new, unchecked task item; in a plain item, a
// plain one.
function splitItem(state, dispatch) {
	const { $from } = state.selection;
	for (let d = $from.depth; d > 0; d--) {
		const node = $from.node(d);
		if (node.type === nodes.list_item) {
			const attrs = node.attrs.checked == null ? null : { checked: false };
			return splitListItem(nodes.list_item, attrs)(state, dispatch);
		}
	}
	return false;
}

// Space on an empty list item (a bullet, number, letter or task just made
// with Enter) indents it, as Tab does, instead of typing a space. The first
// item of a list can't go in further, so there it's a space as usual.
function emptyItemDepth(state) {
	const { selection } = state;
	if (!selection.empty) return -1;
	const { $from } = selection;
	if ($from.parent.type !== nodes.paragraph || $from.parent.content.size !== 0 || $from.depth < 2) return -1;
	const item = $from.node(-1);
	if (item.type !== nodes.list_item || $from.index(-1) !== 0) return -1;
	return $from.depth - 1;
}

export function indentEmptyItem(state, dispatch) {
	if (emptyItemDepth(state) < 0) return false;
	return sinkListItem(nodes.list_item)(state, dispatch);
}

// Enter on an Android phone keyboard isn't a key press: the browser makes the
// new line itself and the editor reads it back after. On an empty list item
// Chrome moves the item out of its list in its own way (a list straight
// inside a list), which reads back as the sub-list becoming an item of its
// own: "1. … 2. [a. b.] 3." instead of "1. [a. b.] 2.". So the editor's own
// Enter runs first, and the browser's is stopped.
const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
const androidEnterPlugin = new Plugin({
	props: {
		handleDOMEvents: {
			beforeinput(view, e) {
				if (!isAndroid || e.inputType !== "insertParagraph" || view.composing) return false;
				// Anything typed just before has to be in the editor first.
				view.domObserver?.flush?.();
				const enter = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
				if (!view.someProp("handleKeyDown", (f) => f(view, enter))) return false;
				e.preventDefault();
				return true;
			},
		},
	},
});

// Through typed text, so it works with phone keyboards too, which don't send key presses.
const spaceIndentPlugin = new Plugin({
	props: {
		handleTextInput(view, from, to, text) {
			if (text !== " " || from !== to) return false;
			return indentEmptyItem(view.state, view.dispatch);
		},
	},
});

const insertHardBreak = chainCommands(exitCode, (state, dispatch) => {
	if (dispatch) dispatch(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
	return true;
});

// Images go in as their own paragraph (filling the current one if it's
// empty), so each sits on its own line like a block.
export function insertImages(view, srcs, pos) {
	if (!srcs.length) return;
	const images = srcs.map((src) => nodes.paragraph.create(null, nodes.image.create({ src, alt: "", title: "" })));
	const { state } = view;
	const $pos = state.doc.resolve(pos ?? state.selection.from);
	let tr = state.tr;
	if ($pos.parent.type === nodes.paragraph && $pos.parent.content.size === 0 && $pos.depth > 0) {
		tr = tr.replaceWith($pos.before(), $pos.after(), images);
	} else if ($pos.depth > 0 && !$pos.parent.type.spec.code) {
		// Right under the line, in whatever holds it (a callout, a list item, a
		// quote), not after the whole block it sits in.
		const after = $pos.after();
		tr = tr.insert(after, images);
	} else {
		tr = tr.replaceSelectionWith(images[0]);
	}
	view.dispatch(tr.scrollIntoView());
}

function imageFiles(list) {
	return Array.from(list || []).filter((f) => f.type.startsWith("image/"));
}

async function insertImageFiles(view, files, pos) {
	const srcs = [];
	for (const file of files) {
		try {
			srcs.push(await fileToDataURL(file));
		} catch (e) {
			report("A picture could not be put in the note", e, { part: "Files" });
			/* unreadable file — skip it */
		}
	}
	if (!view.isDestroyed) insertImages(view, srcs, pos);
}

export function pickImages(view) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = "image/*";
	input.multiple = true;
	input.addEventListener("change", () => insertImageFiles(view, imageFiles(input.files)));
	input.click();
}

// Ticked task items below unticked ones, in every task list (a checklist
// note's "checked last" option). Same as sortChecklistMarkdown, on the document.
function sortTasks(node) {
	if (node.isTextblock || node.isLeaf) return node;
	let kids = [];
	node.forEach((child) => kids.push(sortTasks(child)));
	if (node.type === nodes.bullet_list && kids.some((k) => k.attrs.checked != null)) {
		kids = [...kids.filter((k) => !k.attrs.checked), ...kids.filter((k) => k.attrs.checked)];
	}
	return node.copy(Fragment.fromArray(kids));
}

// Adds the reordering to a transaction, keeping the cursor where it was.
function withSortedTasks(tr) {
	const sorted = sortTasks(tr.doc);
	if (sorted.eq(tr.doc)) return tr;
	const { from } = tr.selection;
	tr.replaceWith(0, tr.doc.content.size, sorted.content);
	tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
	return tr;
}

// ── Keys and typing shortcuts ─────────────────────────────────────────────

// Mod-E: inline code on the selected words. Turning it on leaves a space
// after them, so the words typed next aren't code.
function inlineCode(state, dispatch) {
	const { from, to, empty } = state.selection;
	const adding = !empty && !state.doc.rangeHasMark(from, to, marks.code);
	return toggleMark(marks.code)(
		state,
		dispatch &&
			((tr) => {
				// The words stay selected; the space goes after them.
				if (adding) addSpaceAfterCode(tr, to).setSelection(TextSelection.create(tr.doc, from, to));
				dispatch(tr);
			}),
	);
}

function buildKeymap() {
	const keys = {
		"Mod-z": undo,
		"Shift-Mod-z": redo,
		"Mod-y": redo,
		Backspace: chainCommands(undoInputRule, unwrapInlineMath),
		"Mod-Shift-m": insertInlineMath,
		"Mod-b": toggleMark(marks.strong),
		"Mod-i": toggleMark(marks.em),
		"Mod-u": toggleMark(marks.underline),
		"Mod-Shift-x": toggleMark(marks.strike),
		"Mod-.": toggleMark(marks.sup),
		"Mod-,": toggleMark(marks.sub),
		"Mod-Alt-f": insertFootnote,
		"Mod-Shift-h": toggleMark(marks.highlight),
		"Mod-e": inlineCode,
		"Shift-Enter": insertHardBreak,
		"Mod-Enter": exitCode,
		Enter: chainCommands(enterBlockMath, splitItem),
		Tab: chainCommands(goToNextCell(1), sinkListItem(nodes.list_item)),
		"Shift-Tab": chainCommands(goToNextCell(-1), liftListItem(nodes.list_item)),
		"Mod-[": liftListItem(nodes.list_item),
		"Mod-]": sinkListItem(nodes.list_item),
		"Mod-Alt-0": setBlockType(nodes.paragraph),
		"Mod-Shift-9": toggleTaskItem,
	};
	for (let level = 1; level <= 6; level++) keys[`Mod-Alt-${level}`] = setBlockType(nodes.heading, { level });
	return keys;
}

// `**bold**`, `==highlight==`, ... — wraps the text between the delimiters in
// the mark once the closing delimiter is typed.
// `afterWord`: the mark may follow a word straight on (`mc^2^`, `H~2~O`).
// `loose`: spaces before the closing marks are allowed and dropped
// (`*“How do I monetise this?” *` is italic, its space gone).
function markRule(delim, type, { afterWord = false, loose = false } = {}) {
	const d = delim.replace(/[*+^$.?()[\]{}|\\]/g, "\\$&");
	const c = delim[0].replace(/[*+^$.?()[\]{}|\\]/g, "\\$&");
	const re = new RegExp(`(?<![${afterWord ? "" : "\\w"}${c}])${d}([^${c}\\s](?:[^${c}]*[^${c}\\s])?)${loose ? "[ \\t]*" : ""}${d}$`);
	return new InputRule(re, (state, match, start, end) => {
		// Inside `$…` math still being typed, `^` and `_` are TeX, not marks.
		if (inOpenMath(state, start)) return null;
		const inner = match[1];
		const textStart = start + delim.length;
		const textEnd = textStart + inner.length;
		const tr = state.tr.delete(textEnd, end).delete(start, textStart);
		tr.addMark(start, start + inner.length, type.create()).removeStoredMark(type);
		// `code` gets a space after it, so what's typed next is plain text.
		if (type === marks.code) addSpaceAfterCode(tr, start + inner.length);
		return tr;
	});
}

/**
 * Whether `pos` is after a `$` that opens math not yet closed, on its line:
 * an odd number of dollars before it, the last one followed by TeX (not a
 * space, and not a digit, as a price like "$5" is).
 */
function inOpenMath(state, pos) {
	const $pos = state.doc.resolve(pos);
	const parts = $pos.parent.textBetween(0, $pos.parentOffset, null, " ").replace(/\\\$/g, "").split("$");
	return parts.length % 2 === 0 && /^[^\s\d$]/.test(parts[parts.length - 1]);
}

// `[ ] `, `[x] ` or `-[] ` at the start of a line makes it a task item.
const taskRule = new InputRule(/^[-*+]?\[([ xX]?)\]\s$/, (state, match, start, end) => {
	const checked = /x/i.test(match[1]);
	const $start = state.doc.resolve(start);
	const item = $start.depth >= 2 ? $start.node(-1) : null;
	if (item?.type === nodes.list_item && $start.index(-1) === 0) {
		return state.tr.delete(start, end).setNodeMarkup($start.before(-1), null, { ...item.attrs, checked });
	}
	const tr = state.tr.delete(start, end);
	const range = tr.doc.resolve(start).blockRange();
	const wrapping = range && findWrapping(range, nodes.bullet_list);
	if (!wrapping) return null;
	return tr.wrap(
		range,
		wrapping.map((w) => (w.type === nodes.list_item ? { type: w.type, attrs: { checked } } : w)),
	);
});

// `a. `, `A. `, `i. ` or `I. ` at the start of a line starts a lettered or
// Roman list, just as `1. ` starts a numbered one; the next letter typed
// under a list of that kind carries it on.
const letterListRule = new InputRule(/^([a-zA-Z]{1,2}|[ivxlcdmIVXLCDM]{1,7})\.\s$/, (state, match, start, end) => {
	const $start = state.doc.resolve(start);
	if ($start.parent.type !== nodes.paragraph) return null;
	const readings = readMarker(match[1]);
	if (!readings.length) return null;
	// Carrying on the list just above?
	const before = $start.depth >= 1 && $start.index($start.depth - 1) > 0 ? $start.node($start.depth - 1).child($start.index($start.depth - 1) - 1) : null;
	const next = before?.type === nodes.ordered_list && before.attrs.kind ? before.childCount + before.attrs.order : 0;
	const hit = (next && readings.find((r) => r.kind === before.attrs.kind && r.n === next)) || readings.find((r) => r.n === 1);
	if (!hit) return null;
	const joins = !!next && hit.kind === before.attrs.kind && hit.n === next;
	const tr = state.tr.delete(start, end);
	const range = tr.doc.resolve(start).blockRange();
	const wrapping = range && findWrapping(range, nodes.ordered_list, { order: hit.n, tight: true, kind: hit.kind });
	if (!wrapping) return null;
	tr.wrap(range, wrapping);
	if (joins) {
		const joinAt = start - 1;
		const $join = tr.doc.resolve(joinAt);
		if ($join.nodeBefore?.type === nodes.ordered_list && $join.nodeAfter?.type === nodes.ordered_list) tr.join(joinAt);
	}
	return tr;
});

const dividerRule = new InputRule(/^(?:---|___|\*\*\*)$/, (state, _match, start, end) => {
	const $start = state.doc.resolve(start);
	if ($start.parent.type !== nodes.paragraph || $start.depth === 0) return null;
	const tr = state.tr.replaceWith($start.before(), $start.after(), [nodes.horizontal_rule.create(), nodes.paragraph.create()]);
	return tr.setSelection(TextSelection.near(tr.doc.resolve($start.before() + 2)));
});

// In a new quote, a bracket turns its first line into a callout.
const quoteToCallout = new InputRule(/^\[$/, (state, _match, start) => {
	const $start = state.doc.resolve(start);
	const depth = $start.depth - 1;
	if (depth < 1 || $start.node(depth).type !== nodes.blockquote || $start.index(depth) !== 0 || $start.parent.content.size) return null;
	return addLineAfter(state.tr.setNodeMarkup($start.before(depth), nodes.callout), nodes.callout);
});

const calloutLookRule = new InputRule(/^!([^\]\s]{1,40})\]$/, (state, match, start, end) => {
	const $start = state.doc.resolve(start);
	const depth = $start.depth - 1;
	if (depth < 1 || $start.node(depth).type !== nodes.callout || $start.index(depth) !== 0) return null;
	const look = parseCalloutMarker(match[1]);
	return state.tr.delete(start, end).setNodeMarkup($start.before(depth), null, look);
});

function buildInputRules() {
	return inputRules({
		rules: [
			textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (m) => ({ level: m[1].length })),
			wrappingInputRule(/^\s*>\s$/, nodes.blockquote, null, () => false),
			lineAfterRule(wrappingInputRule(/^\s*>\s+\[$/, nodes.callout), nodes.callout),
			quoteToCallout,
			calloutLookRule,
			taskRule,
			wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
			wrappingInputRule(
				/^(\d+)\.\s$/,
				nodes.ordered_list,
				(m) => ({ order: +m[1] }),
				(m, node) => !node.attrs.kind && node.childCount + node.attrs.order === +m[1],
			),
			letterListRule,
			// Three backticks start a code block at once.
			lineAfterRule(textblockTypeInputRule(/^```$/, nodes.code_block), nodes.code_block),
			dividerRule,
			blockMathRule,
			inlineMathRule,
			markRule("**", marks.strong, { loose: true }),
			markRule("*", marks.em, { loose: true }),
			markRule("~~", marks.strike),
			markRule("==", marks.highlight),
			markRule("++", marks.underline),
			markRule("^", marks.sup, { afterWord: true }),
			markRule("~", marks.sub, { afterWord: true }),
			markRule("`", marks.code),
		],
	});
}

// ── Plugins ───────────────────────────────────────────────────────────────

// "Start typing here..." on the empty line holding the cursor (or on the
// first line of an empty note).
function placeholderPlugin(text) {
	return new Plugin({
		props: {
			decorations(state) {
				const { doc, selection } = state;
				let target = null;
				if (doc.childCount === 1 && doc.firstChild.isTextblock && doc.firstChild.content.size === 0) target = 0;
				// Not in a table cell: an empty cell stays blank.
				else if (selection.empty && selection.$from.parent.type === nodes.paragraph && selection.$from.parent.content.size === 0 && !selection.$from.node(-1).type.spec.tableRole) {
					target = selection.$from.before();
				}
				if (target == null) return null;
				const node = doc.nodeAt(target);
				return DecorationSet.create(doc, [
					Decoration.node(target, target + node.nodeSize, { class: "is-empty", "data-placeholder": text }),
				]);
			},
		},
	});
}

// Images pasted or dropped in are compressed and stored inline.
const imageDropPlugin = new Plugin({
	props: {
		handlePaste(view, event) {
			const files = imageFiles(event.clipboardData?.files);
			if (!files.length) return false;
			event.preventDefault();
			insertImageFiles(view, files);
			return true;
		},
		handleDrop(view, event) {
			const files = imageFiles(event.dataTransfer?.files);
			if (!files.length) return false;
			event.preventDefault();
			const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
			insertImageFiles(view, files, pos);
			return true;
		},
	},
});

// Pasted text's lines are lines of their own, as a plain paste makes them:
// Markdown reads lines one under the other as one paragraph with breaks, and a
// paragraph thousands of lines long made every key after the paste slow.
function linesApart(doc) {
	const blocks = [];
	doc.forEach((block) => {
		if (block.type !== nodes.paragraph || !block.content.content.some((n) => n.type === nodes.hard_break)) {
			blocks.push(block);
			return;
		}
		let line = [];
		block.forEach((n) => {
			if (n.type !== nodes.hard_break) line.push(n);
			else {
				blocks.push(nodes.paragraph.create(block.attrs, line));
				line = [];
			}
		});
		blocks.push(nodes.paragraph.create(block.attrs, line));
	});
	return doc.type.create(doc.attrs, blocks);
}

// Parse checklists and Markdown pasted as plain text (a table, headings,
// lists, bold…), anywhere in the note and in a table's cell. HTML with its own
// formatting (a web page, a doc) is left to the editor's own paste.
const markdownPastePlugin = new Plugin({
	props: {
		handlePaste(view, event) {
			const text = event.clipboardData?.getData("text/plain");
			const selection = view.state.selection;
			const { $from, $to } = selection;
			// Picked cells are filled by prosemirror-tables' own paste.
			if (!text || $from.parent.type.spec.code || selection instanceof CellSelection) return false;
			const inCell = selection instanceof TextSelection && $from.sameParent($to) && Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1)).some((node) => ["cell", "header_cell"].includes(node.type.spec.tableRole));
			const html = event.clipboardData.getData("text/html");
			// A checkbox cell's "[x]" would read as a checklist, and its table be lost.
			if (html.includes("data-pm-slice") && /<table\b/i.test(html)) return false;
			if (inCell ? html : !hasTaskLines(text) && (richHtml(html) || !looksLikeMarkdown(text))) return false;
			const doc = inCell ? parseMarkdown(text.replace(/\r\n?/g, "\n")) : linesApart(parseMarkdown(text.replace(/\r\n?/g, "\n")));
			let tr = view.state.tr;
			if (inCell) {
				if (!nodes.table_cell.validContent(doc.content)) return false;
				const paragraph = doc.childCount === 1 && doc.firstChild.type === nodes.paragraph ? doc.firstChild : null;
				const plain = paragraph?.childCount === 1 && paragraph.firstChild.isText && !paragraph.firstChild.marks.length;
				if (plain) return false;
				tr = tr.replaceSelection(new Slice(paragraph ? paragraph.content : doc.content, 0, 0));
			} else if ($from.parent.type === nodes.paragraph && $from.parent.content.size === 0 && $from.depth === 1) {
				// On an empty line the list takes that line's place.
				tr = tr.replaceWith($from.before(), $from.after(), doc.content);
			} else if (doc.childCount === 1 && doc.firstChild.type === nodes.paragraph) {
				// Words alone (**bold**, a link) join the line they are pasted into.
				tr = tr.replaceSelection(new Slice(doc.content, 1, 1));
			} else {
				tr = tr.replaceSelection(new Slice(doc.content, 0, 0));
			}
			event.preventDefault();
			view.dispatch(tr.scrollIntoView());
			return true;
		},
	},
});

// A task item shows a tappable checkbox before its text; checking it strikes
// the text through (see `.task-item` in the styles).
class ListItemView {
	constructor(node, view, getPos, sortChecked) {
		this.node = node;
		this.dom = document.createElement("li");
		if (node.attrs.checked == null) {
			this.contentDOM = this.dom;
			return;
		}
		this.dom.className = "task-item";
		this.box = document.createElement("span");
		this.box.className = "task-item__box";
		this.box.contentEditable = "false";
		this.box.setAttribute("role", "checkbox");
		// Ticking a box never moves the cursor or focuses the editor, so on a
		// phone the keyboard doesn't come up for it. Cancelling the press stops
		// the focus (and, on touch, the click), so the tick happens on release.
		const cancel = (e) => e.preventDefault();
		this.box.addEventListener("mousedown", cancel);
		this.box.addEventListener("pointerdown", cancel);
		this.box.addEventListener("touchstart", cancel, { passive: false });
		this.box.addEventListener("pointerup", (e) => {
			if (e.button !== 0) return;
			const pos = getPos();
			if (pos == null) return;
			const tr = view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, checked: !this.node.attrs.checked });
			view.dispatch(sortChecked() ? withSortedTasks(tr) : tr);
		});
		this.contentDOM = document.createElement("div");
		this.contentDOM.className = "task-item__text";
		this.dom.append(this.box, this.contentDOM);
		this.render();
	}

	render() {
		const checked = !!this.node.attrs.checked;
		this.dom.dataset.checked = String(checked);
		this.box.setAttribute("aria-checked", String(checked));
		this.box.innerHTML = checked ? squareCheckIcon : squareIcon;
	}

	update(node) {
		if (node.type !== this.node.type || (node.attrs.checked == null) !== (this.node.attrs.checked == null)) return false;
		this.node = node;
		if (this.box) this.render();
		return true;
	}

	stopEvent(event) {
		return !!this.box && this.box.contains(event.target);
	}

	ignoreMutation(mutation) {
		return !!this.box && this.box.contains(mutation.target);
	}
}

// A callout: its icon, then its text. Tapping the icon opens the picker
// (presets like Info and Alert, every Lucide icon, the lab's beta ones, or
// an emoji, and the callout's color).
class CalloutView {
	constructor(node, view, getPos) {
		this.node = node;
		this.dom = document.createElement("div");
		this.dom.className = "callout";
		this.icon = document.createElement("button");
		this.icon.type = "button";
		this.icon.className = "callout__icon";
		this.icon.contentEditable = "false";
		this.icon.title = "Change icon";
		this.icon.setAttribute("aria-label", "Change callout icon");
		this.icon.addEventListener("mousedown", (e) => e.preventDefault());
		this.icon.addEventListener("click", () => {
			if (!view.editable) return;
			this.icon.classList.add("is-open");
			// A change of icon, color or both (a preset); only what's given changes.
			const set = (attrs, { focus = true } = {}) => {
				const pos = getPos();
				if (pos == null) return;
				view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, ...attrs }));
				if (focus) view.focus();
			};
			openIconPicker(
				this.icon,
				this.node.attrs.icon,
				(icon, color) => set(color === undefined ? { icon } : { icon, color }),
				() => this.icon.classList.remove("is-open"),
				{ color: this.node.attrs.color || "", onColor: (color) => set({ color }, { focus: false }) },
			);
		});
		this.contentDOM = document.createElement("div");
		this.contentDOM.className = "callout__body";
		this.dom.append(this.icon, this.contentDOM);
		this.render();
	}

	render() {
		const { icon, color } = this.node.attrs;
		this.dom.dataset.icon = icon;
		if (color) this.dom.dataset.color = color;
		else delete this.dom.dataset.color;
		// A color picked by hand (`#rrggbb`) is set here; named ones are in the CSS.
		this.dom.style.cssText = calloutColorStyle(color);
		if (!/^[a-z0-9-]+$/.test(icon)) {
			this.icon.textContent = icon;
			return;
		}
		const now = iconSVGNow(icon);
		this.icon.innerHTML = now || iconSVGNow("pencil");
		if (!now) iconSVG(icon).then((svg) => svg && this.node.attrs.icon === icon && (this.icon.innerHTML = svg));
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		const changed = node.attrs.icon !== this.node.attrs.icon || node.attrs.color !== this.node.attrs.color;
		this.node = node;
		if (changed) this.render();
		return true;
	}

	stopEvent(event) {
		return this.icon.contains(event.target);
	}

	ignoreMutation(mutation) {
		return this.icon.contains(mutation.target);
	}
}

// A code block with a Copy button at its corner, shown while pointed at.
class CodeBlockView {
	constructor(node) {
		this.node = node;
		this.dom = document.createElement("div");
		this.dom.className = "code-block";
		const pre = document.createElement("pre");
		this.contentDOM = document.createElement("code");
		pre.append(this.contentDOM);
		this.dom.append(pre, codeCopyButton(() => this.node.textContent));
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		this.node = node;
		return true;
	}

	ignoreMutation(m) {
		return !this.contentDOM.contains(m.target);
	}
}

// A picture shows its caption underneath (set with the image bar's Caption
// button); the caption itself is edited there, not typed in place. Picked, it
// shows a corner to drag for its width (a percent of the column it sits in,
// models/picture-layout.js); the arrow keys on the corner change it by 5, and
// a double-click on it puts the picture back at its own size.
class ImageView {
	constructor(node, view, getPos) {
		this.view = view;
		this.getPos = getPos;
		this.dom = document.createElement("span");
		this.dom.className = "pm-figure";
		this.img = document.createElement("img");
		this.caption = document.createElement("span");
		this.caption.className = "pm-figure__caption";
		this.caption.contentEditable = "false";
		this.grip = document.createElement("span");
		this.grip.className = "pm-figure__grip";
		this.grip.contentEditable = "false";
		this.grip.tabIndex = 0;
		this.grip.setAttribute("role", "slider");
		this.grip.setAttribute("aria-label", "Picture width");
		this.grip.setAttribute("aria-valuemin", String(MIN_WIDTH));
		this.grip.setAttribute("aria-valuemax", String(MAX_WIDTH));
		this.grip.title = "Drag to resize. Double-click for its own size";
		this.dom.append(this.img, this.caption, this.grip);
		this.grip.addEventListener("pointerdown", (e) => this.startResize(e));
		this.grip.addEventListener("keydown", (e) => this.keyResize(e));
		this.grip.addEventListener("dblclick", (e) => {
			e.preventDefault();
			this.setWidth(null);
		});
		this.render(node);
	}

	/** The column the picture's width is a share of: the block it sits in. */
	columnWidth() {
		const block = this.dom.closest("p, li, td, th, .callout__body, blockquote") || this.dom.parentElement;
		return Math.max(1, block ? block.clientWidth : 1);
	}

	/** The width it shows at now, as a percent of its column. */
	shownWidth() {
		return cleanWidth((this.img.getBoundingClientRect().width / this.columnWidth()) * 100) ?? MAX_WIDTH;
	}

	showWidth(width) {
		if (width) {
			this.dom.dataset.width = String(width);
			this.dom.style.setProperty("--pic-w", `${width}%`);
		} else {
			delete this.dom.dataset.width;
			this.dom.style.removeProperty("--pic-w");
		}
		// Not on the page yet (being made): no size to read; the corner says it once it's used.
		this.grip.setAttribute("aria-valuenow", String(width || (this.dom.isConnected ? this.shownWidth() : MAX_WIDTH)));
	}

	/** Keeps the width in the note (a full-width picture dragged becomes one at its own place). */
	setWidth(width) {
		const pos = this.getPos();
		if (typeof pos !== "number") return;
		const attrs = { ...this.node.attrs, width: cleanWidth(width) };
		if (attrs.width && attrs.layout === "full") attrs.layout = "";
		const tr = this.view.state.tr.setNodeMarkup(pos, null, attrs);
		tr.setSelection(NodeSelection.create(tr.doc, pos));
		this.view.dispatch(tr);
	}

	startResize(e) {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		const rect = this.img.getBoundingClientRect();
		const column = this.columnWidth();
		// A picture at the right grows leftward from its right edge; any other, rightward from its left.
		const fromRight = this.node.attrs.layout === "right";
		let width = this.shownWidth();
		this.grip.setPointerCapture(e.pointerId);
		this.dom.classList.add("is-resizing");
		const move = (ev) => {
			const px = fromRight ? rect.right - ev.clientX : ev.clientX - rect.left;
			width = cleanWidth((px / column) * 100);
			this.showWidth(width);
		};
		const end = () => {
			this.grip.removeEventListener("pointermove", move);
			this.grip.removeEventListener("pointerup", end);
			this.grip.removeEventListener("pointercancel", end);
			this.dom.classList.remove("is-resizing");
			this.setWidth(width);
		};
		this.grip.addEventListener("pointermove", move);
		this.grip.addEventListener("pointerup", end);
		this.grip.addEventListener("pointercancel", end);
	}

	keyResize(e) {
		const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
		if (step) {
			e.preventDefault();
			e.stopPropagation();
			this.setWidth((this.node.attrs.width || this.shownWidth()) + step);
			requestAnimationFrame(() => this.grip.focus());
		} else if (e.key === "Home") {
			e.preventDefault();
			this.setWidth(null);
		}
	}

	stopEvent(e) {
		return !!e.target.closest?.(".pm-figure__grip");
	}

	render(node) {
		this.node = node;
		const { src, alt, title, layout } = node.attrs;
		if (this.img.getAttribute("src") !== src) this.img.src = src;
		// Full width, or at the left or right with the words beside it (models/picture-layout.js).
		if (layout) this.dom.dataset.layout = layout;
		else delete this.dom.dataset.layout;
		this.showWidth(node.attrs.width);
		this.img.alt = alt || "";
		this.caption.textContent = title || "";
		this.caption.hidden = !title;
	}

	update(node) {
		if (node.type !== this.node.type) return false;
		this.render(node);
		return true;
	}

	selectNode() {
		this.img.classList.add("ProseMirror-selectednode");
		this.dom.classList.add("is-picked");
	}

	deselectNode() {
		this.img.classList.remove("ProseMirror-selectednode");
		this.dom.classList.remove("is-picked");
	}

	ignoreMutation() {
		return true;
	}
}

// ── Editor ────────────────────────────────────────────────────────────────

/**
 * options.onDefine(word): the selection toolbar's Define button, shown for a
 * single word. options.dock: the "/" blocks sit in a row above the editor,
 * always in view, instead of in a menu that pops up at the cursor;
 * options.dockEnd: an element of the page's own put at the row's very end.
 * options.phoneBar: on a phone the row sits at the bottom over the keyboard, with
 * a chevron that opens every tool in a panel (dock-panel.js; the Notepad).
 * options.textSize: { sizes, get, set }, a Text size button in the row (the Notepad).
 */
export function createBodyEditor(root, { onDefine, dock: docked = false, dockClass = "", dockWhileEditing = false, dockEnd = null, phoneBar = false, textSize = null } = {}) {
	let view = null;
	let dock = null;
	if (docked) {
		dock = document.createElement("div");
		dock.className = `pm-dock${dockClass ? ` ${dockClass}` : ""}`;
		// dockWhileEditing: the row shows only while there's a note to edit.
		if (dockWhileEditing) dock.hidden = true;
		root.before(dock);
	}

	let sortChecked = false;
	// Locked by setEditable, kept across mounts.
	let locked = false;

	async function mount(markdown, { onChange, placeholder = "Start typing here...", label = "Note text", sortChecked: sort = false, timecodes = false, snapshot } = {}) {
		sortChecked = sort;
		destroy();
		const host = document.createElement("div");
		host.className = "pm-editor";
		root.append(host);
		const state = snapshot || EditorState.create({
			doc: parseMarkdown(markdown),
			plugins: [
				// First, so the `[[` picker and the slash menu see Enter/arrow keys before the keymaps.
				wikilinkPlugin(),
				menusPlugin({ toggleTaskItem, pickImages, onDefine, dock, dockEnd, phoneBar, textSize }),
				// Before the keymaps, so Tab and → fill in an answer on offer.
				mathGhostPlugin(),
				// Before anything that reads Backspace or typed words.
				tableSpanPlugin(),
				tableControlsPlugin(),
				// Before the cell picker: a finger on a column's line sizes it.
				tableTouchResizePlugin(),
				tableTouchSelectPlugin(),
				// Before the keymaps: a picked smart cell opens its picker on Enter or a letter.
				smartTablePlugin(),
				buildInputRules(),
				keymap(buildKeymap()),
				keymap(baseKeymap),
				history(),
				dropCursor({ color: "var(--teal)", width: 2 }),
				gapCursor(),
				// Drag a column's edge to size it; before tableEditing, as prosemirror-tables asks. Our TableView draws the table.
				tableWidthsPlugin(),
				columnResizing({ View: null, cellMinWidth: COLUMN_MIN, defaultCellMinWidth: CELL_MIN }),
				// Before tableEditing, whose own paste cuts a copied table to the picked cells.
				tableClipboardPlugin(),
				tableEditingPlugin(),
				placeholderPlugin(placeholder),
				imageDropPlugin,
				markdownPastePlugin,
				spaceIndentPlugin,
				androidEnterPlugin,
				footnotePlugin(),
				findPlugin(),
				colorSwatchPlugin(),
				mathEditingPlugin(),
				// Times like 0:45 jump the reader's video (the notes pad only).
				...(timecodes ? [timecodesPlugin()] : []),
			],
		});
		if (dock && dockWhileEditing) dock.hidden = false;
		view = new EditorView(host, {
			state,
			nodeViews: {
				list_item: (node, v, getPos) => new ListItemView(node, v, getPos, () => sortChecked),
				image: (node, v, getPos) => new ImageView(node, v, getPos),
				callout: (node, v, getPos) => new CalloutView(node, v, getPos),
				code_block: (node) => new CodeBlockView(node),
				math_inline: (node, v, getPos) => new MathInlineView(node, v, getPos),
				math_block: (node, v, getPos) => new MathBlockView(node, v, getPos),
				canvas_block: (node, v, getPos) => new CanvasBlockView(node, v, getPos),
				table: (node, v, getPos) => new TableView(node, v, getPos),
			},
			editable: () => !locked,
			// Screen readers learn a locked box is read-only from aria-readonly, not from contenteditable.
			attributes: () => ({ role: "textbox", "aria-multiline": "true", spellcheck: "true", autocapitalize: "sentences", ...(label ? { "aria-label": label } : {}), ...(placeholder ? { "aria-placeholder": placeholder } : {}), ...(locked ? { "aria-readonly": "true" } : {}) }),
			dispatchTransaction(tr) {
				if (!view) return;
				view.updateState(view.state.apply(tr));
				if (tr.docChanged && onChange) onChange();
			},
		});
	}

	// Written out once for each state of the note: with photos in it that is
	// megabytes, and Save, the draft and the word count all ask for it.
	let written = { doc: null, markdown: "" };
	function getMarkdown() {
		if (!view) return "";
		if (written.doc !== view.state.doc) written = { doc: view.state.doc, markdown: serializeMarkdown(view.state.doc) };
		return written.markdown;
	}

	/** Whether there is a picture in the note, without writing the note out. */
	function hasPicture() {
		let found = false;
		view?.state.doc.descendants((node) => {
			if (node.type === nodes.image && node.attrs.src) found = true;
			return !found;
		});
		return found;
	}

	// The checklist's boxes: how many are ticked, of how many.
	function getTasks() {
		let done = 0;
		let total = 0;
		view?.state.doc.descendants((node) => {
			if (node.type === nodes.list_item && node.attrs.checked != null) {
				total++;
				if (node.attrs.checked) done++;
			}
			// Only blocks hold list items: words need no look inside.
			return !node.isTextblock;
		});
		return { done, total };
	}

	// The text alone, one line per block (no markdown syntax).
	function getText() {
		return view ? view.state.doc.textBetween(0, view.state.doc.content.size, "\n", "\n") : "";
	}

	function focus({ atEnd = false } = {}) {
		if (!view || !view.dom.getClientRects().length) return;
		if (atEnd) view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)).scrollIntoView());
		view.focus();
	}

	function destroy() {
		if (view) {
			try {
				view.destroy();
			} catch (_) {
				/* already gone */
			}
			view = null;
			written = { doc: null, markdown: "" };
		}
		root.innerHTML = "";
		if (dock && dockWhileEditing) dock.hidden = true;
	}

	// Adds `markdown` at the end of the note, then an empty line with the
	// cursor on it, ready to write beneath (the reader's "comment" button).
	function appendMarkdown(markdown) {
		if (!view) return;
		const { doc } = view.state;
		const last = doc.lastChild;
		const blank = last && last.type === nodes.paragraph && last.content.size === 0;
		const from = blank ? doc.content.size - last.nodeSize : doc.content.size;
		const added = parseMarkdown(markdown).content.append(Fragment.from(nodes.paragraph.create()));
		const tr = view.state.tr.replaceWith(from, doc.content.size, added);
		tr.setSelection(TextSelection.atEnd(tr.doc));
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	/** Puts a block ("canvas") where the cursor is, as "/" does: for a button outside the editor. */
	function insertBlock(kind) {
		if (!view || locked) return;
		applyBlock(view, kind, { toggleTaskItem, addLineAfter });
		view.focus();
	}

	// Turns the "checked last" option on or off; on, it reorders the lists now.
	function setSortChecked(on) {
		sortChecked = on;
		if (on && view) {
			const tr = withSortedTasks(view.state.tr);
			if (tr.docChanged) view.dispatch(tr);
		}
	}

	// Locks or unlocks the writing (Quick Note while the Notepad holds its draft).
	function setEditable(on) {
		locked = !on;
		view?.setProps({ editable: () => !locked });
	}

	return { mount, getMarkdown, hasPicture, setSortChecked, getText, getTasks, focus, destroy, snapshot: () => view?.state, appendMarkdown, insertBlock, setEditable };
}

