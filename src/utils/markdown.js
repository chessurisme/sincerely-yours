// Renders a note's markdown body to sanitized HTML for the card view, so
// bullets, checklists, and images show as themselves rather than raw syntax.
import { purify } from "./purify.js";
import { footnotesToggleEl } from "../views/footnotes-toggle.js";
import { drawSmartTable } from "../views/smart-cells.js";
import { decodeSmart } from "../models/smart-table.js";
import { pictureWidth } from "./picture-width.js";
import { Marked, marked } from "marked";
import { addColorSwatches } from "./colors.js";
import { hasTableLayout, layoutAlign, layoutColor, mergeOwners, readTableLayout, TABLE_OPTIONS_RE, unpackTableCell } from "./table-layout.js";
import { normalizeTasks } from "./tasks.js";
import { tightenEmphasis } from "./tight-emphasis.js";
import { readMark } from "../models/picture-layout.js";
import { LIST_TAG, LIST_TAG_RE, readLetterLists } from "./letter-lists.js";
import { aroundPictures, holdPictures } from "./held-pictures.js";
import { INLINE_MATH_RE, mathReady, texToHTML } from "./tex.js";
import { calloutColorStyle, isLucideIcon, parseCalloutMarker } from "../models/callouts.js";

const wikilinkExtension = {
	// `[[Note title]]` (or `[[note id]]`) links to another note. The editor
	// saves the brackets escaped (`\[\[Note]]`), so either form matches.
	// views/note-links.js (resolveWikilinks) finds the note and fills in the label.
	name: "wikilink",
	level: "inline",
	start: (src) => {
		const m = /\\?\[\\?\[/.exec(src);
		return m ? m.index : -1;
	},
	tokenizer(src) {
		const match = WIKILINK_MD_RE.exec(src);
		if (!match) return;
		const target = unescapeMd(match[1]).trim();
		if (!target) return;
		return { type: "wikilink", raw: match[0], target };
	},
	renderer(token) {
		const t = escapeAttr(token.target);
		return `<a class="wikilink" href="#" data-wikilink="${t}">${t}</a>`;
	},
};

// `==text==` and `++text++` (models/markdown-schema.js) are the
// body editor's own markdown syntax for marks GFM doesn't have — marked needs
// matching inline extensions so cards render them as <mark>/<u> instead of
// leaving the literal delimiters in the text.
marked.use({
	gfm: true,
	breaks: true,
	renderer: {
		tablecell(cell) {
			const blocks = unpackTableCell(cell.text);
			if (blocks === null && !cell.text.includes("[")) return false;
			let hasLink = false;
			marked.walkTokens(cell.tokens, (token) => {
				if (token.type === "link" && token.raw.startsWith("[")) hasLink = true;
			});
			if (blocks === null && !hasLink) return false;
			const tag = cell.header ? "th" : "td";
			const align = /^[a-z]+$/.test(cell.align || "") ? ` align="${cell.align}"` : "";
			const content = blocks === null ? this.parser.parseInline(cell.tokens) : marked.parse(blocks);
			return `<${tag}${align} data-markdown-cell>${content}</${tag}>\n`;
		},
	},
	extensions: [
		// LaTeX math (models/markdown-schema.js): `$$` … `$$` on lines of its
		// own, and `$x^2$` in a line. Drawn by KaTeX (utils/tex.js).
		{
			name: "mathBlock",
			level: "block",
			start: (src) => {
				const m = /(?:^|\n)[ \t]{0,3}\$\$/.exec(src);
				return m ? m.index + (m[0].startsWith("\n") ? 1 : 0) : -1;
			},
			tokenizer(src) {
				const match = /^ {0,3}\$\$([\s\S]*?)\$\$[ \t]*(?:\n+|$)/.exec(src);
				if (!match || !match[1].trim()) return;
				return { type: "mathBlock", raw: match[0], tex: match[1].trim() };
			},
			renderer(token) {
				return `<div class="math-block" data-tex="${escapeAttr(token.tex)}"></div>\n`;
			},
		},
		{
			name: "mathInline",
			level: "inline",
			start: (src) => {
				const m = /(?<![\\$])\$(?!\$)/.exec(src);
				return m ? m.index : -1;
			},
			tokenizer(src) {
				const match = INLINE_MATH_RE.exec(src);
				if (!match) return;
				return { type: "mathInline", raw: match[0], tex: match[1] };
			},
			renderer(token) {
				return `<span class="math-inline" data-tex="${escapeAttr(token.tex)}"></span>`;
			},
		},
		{
			name: "highlight",
			level: "inline",
			start: (src) => src.indexOf("=="),
			tokenizer(src) {
				const match = /^==([^=\n]+)==/.exec(src);
				if (!match) return;
				return { type: "highlight", raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
			},
			renderer(token) {
				return `<mark>${this.parser.parseInline(token.tokens)}</mark>`;
			},
		},
		{
			name: "underline",
			level: "inline",
			start: (src) => src.indexOf("++"),
			tokenizer(src) {
				const match = /^\+\+([^+\n]+)\+\+/.exec(src);
				if (!match) return;
				return { type: "underline", raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
			},
			renderer(token) {
				return `<u>${this.parser.parseInline(token.tokens)}</u>`;
			},
		},
		// `^raised^` and `~lowered~` (models/markdown-schema.js); one character
		// each, so `~~strike~~` stays a strike.
		...[
			["sup", "^"],
			["sub", "~"],
		].map(([tag, ch]) => ({
			name: tag,
			level: "inline",
			start: (src) => src.indexOf(ch),
			tokenizer(src) {
				const e = ch === "^" ? "\\^" : "~";
				const match = new RegExp(`^${e}(?!${e})((?:\\\\.|[^${e}\\s\\\\])(?:(?:\\\\.|[^${e}\\n\\\\])*?(?:\\\\.|[^${e}\\s\\\\]))?)${e}(?!${e})`).exec(src);
				if (!match) return;
				return { type: tag, raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
			},
			renderer(token) {
				return `<${tag}>${this.parser.parseInline(token.tokens)}</${tag}>`;
			},
		})),
		wikilinkExtension,
	],
});

// `[[…]]` in saved markdown: brackets may carry the editor's escapes. With an
// address after it, it's a plain link whose words have brackets (`[\[2\]](…)`).
const WIKILINK_MD_RE = /^\\?\[\\?\[((?:\\.|[^\\[\]\n])+?)\\?\]\\?\](?!\()/;
const unescapeMd = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");
const ATTR_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeAttr = (s) => s.replace(/[&<>"]/g, (c) => ATTR_ESCAPES[c]);

/** Every `[[target]]` a note's markdown links to, in order. */
export function wikilinkTargets(md) {
	const out = [];
	// Every link has one of these in it. Looking for them is far quicker than the regex, which
	// reads a pasted picture letter by letter.
	if (!md || !(md.includes("[[") || md.includes("[\\["))) return out;
	for (const m of (md || "").matchAll(new RegExp(WIKILINK_MD_RE.source.slice(1), "g"))) {
		const t = unescapeMd(m[1]).trim();
		if (t) out.push(t);
	}
	return out;
}

// A card shows only its top (a long one is cut off with a fade), yet a note
// can be a whole book read from a PDF. Building every word of it made every
// draw of that card slow (a search that found it, too), so a card gets the
// start of a long note: far more than any card can show.
export const CARD_TEXT_MAX = 8000;
const smartOption = (line) => TABLE_OPTIONS_RE.exec(line.replace(/^(?:[ \t]*>[ \t]?)*/, "").trim())?.[2];

export function hasSmartTableOptions(md) {
	return !!md?.includes("smart=") && md.split("\n").some(smartOption);
}
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,}|\$\$)/;
const LINK_DEF_RE = /^\s{0,3}\[[^\]]+\]:\s*\S/;

/** The start of a long note's markdown, cut at a line break, for its card. Short notes are as they are. */
export function cardMarkdown(md, max = CARD_TEXT_MAX) {
	if (!md || md.length <= max) return md;
	// At a blank line if there's one near the end of the part kept, else at a line break.
	let cut = md.lastIndexOf("\n\n", max);
	if (cut < max / 2) cut = md.lastIndexOf("\n", max);
	if (cut < max / 2) cut = max;
	// A picture kept in the text is one long line with no breaks. A cut through
	// it leaves `![1.00](data:…` with no end, which shows as raw code on the
	// card, so the cut moves to just after the picture.
	const pic = md.lastIndexOf("![", cut);
	if (pic >= 0) {
		const close = md.indexOf(")", pic);
		if (close >= cut && /^!\[[^\]]*\]\(/.test(md.slice(pic, pic + 400))) cut = close + 1;
	}
	if (cut >= md.length) return md;
	let head = md.slice(0, cut);
	// A code or math block cut open is closed again, the way it began.
	const open = [];
	for (const line of head.split("\n")) {
		const m = FENCE_RE.exec(line);
		if (!m) continue;
		const mark = m[1].startsWith("$") ? "$$" : m[1];
		if (open.length && mark[0] === open[0][0] && mark.length >= open[0].length) open.pop();
		else if (!open.length) open.push(mark);
	}
	if (open.length) head += `\n${open[0]}`;
	// If the card shows the start of a long smart table, keep the column types
	// that follow its remaining rows so the visible cells still look right.
	if (!open.length && md.includes("smart=", cut) && head.slice(head.lastIndexOf("\n") + 1).includes("|")) {
		const next = /^(?:\n[^\n]*\|[^\n]*)*(?:\n[ \t>\r]*)*\n([^\n]+)/.exec(md.slice(cut))?.[1];
		if (next && smartOption(next)) {
			const quote = /^[ \t]*(?:>[ \t]?)*/.exec(next)[0];
			head += `\n${quote.trimEnd()}\n${next}`;
		}
	}
	// Links written as [words][1] find their address further down: keep those lines.
	const defs = md.slice(cut).split("\n").filter((l) => LINK_DEF_RE.test(l));
	return defs.length ? `${head}\n\n${defs.join("\n")}` : head;
}

/** Gives a picture (or what holds it) its width, a percent of its column. */
export function sizePicture(el, width) {
	el.dataset.width = String(width);
	el.style.setProperty("--pic-w", `${width}%`);
}

export function markdownToCardHTML(md, { smartCheckboxes = false } = {}) {
	if (!md) return "";
	const { text, putBack } = holdPictures(md);
	const html = marked.parse(readLetterLists(tightenEmphasis(normalizeTasks(text)), { tag: true }).text);
	const clean = purify(html, { ADD_ATTR: ["checked", "disabled", "data-wikilink"], FORBID_ATTR: ["data-smart-checkbox", "data-checkbox-index"] });
	return putBack(lazyPictures(drawMath(addColorSwatches(tidyBlocks(clean, smartCheckboxes)))));
}

const commentMarkdown = new Marked({
	gfm: true,
	breaks: true,
	extensions: [wikilinkExtension],
	renderer: {
		html: ({ text }) => escapeAttr(text),
		image: ({ raw }) => escapeAttr(raw),
	},
});

/** Inline Markdown for comment links. HTML stays visible as text, and images never load. */
export function commentLinkHTML(text) {
	return purify(commentMarkdown.parseInline(text), {
		ALLOWED_TAGS: ["a", "br", "code", "del", "em", "strong"],
		ALLOWED_ATTR: ["href", "title", "class", "data-wikilink"],
		ALLOW_DATA_ATTR: false,
	});
}

// Pictures in a note load when they come near the screen, not all at once
// with the thread (a card far down, or a picture in a box never shown, costs
// nothing till then); decoding off the main thread keeps scrolling smooth.
// views/print.js takes this off again, so a print waits for every picture.
function lazyPictures(html) {
	return html.includes("<img") ? html.replace(/<img(?![^>]*\sloading=)/g, '<img loading="lazy" decoding="async"') : html;
}

// Math goes in last, after the HTML is cleaned and tidied: KaTeX's own markup
// (its MathML especially) is more than the cleaner lets through, and it's
// made here from the TeX alone, never from the note's HTML.
const MATH_SPOT_RE = /<(span|div) class="math-(inline|block)" data-tex="([^"]*)"><\/\1>/g;
const ATTR_UNESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
function drawMath(html) {
	if (!html.includes('data-tex="')) return html;
	// Till KaTeX is in (utils/tex.js loads it on first use), the TeX shows as
	// text, marked so it's drawn as math once KaTeX arrives.
	return html.replace(MATH_SPOT_RE, (_, tag, kind, attr) => {
		const tex = attr.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ATTR_UNESCAPES[e]);
		const pending = mathReady() ? "" : " math-pending";
		return `<${tag} class="math-${kind}${pending}" data-tex="${attr}">${texToHTML(tex, kind === "block")}</${tag}>`;
	});
}

// ---- Lists and wide blocks ------------------------------------------------------
//
// After markdown is rendered:
//   - list items with no text (a bullet or checkbox left empty) are dropped;
//   - paragraphs typed as outline items ("1.1. …", "i. …", "a) …", "IV. …")
//     become a real list that keeps the typed marker, hung in its own column;
//   - tables get a wrapper, so they can scroll sideways (Display > Wrap tables
//     and code off) instead of squeezing.

// A table cell's lines: once a line is past CELL_WRAP characters, the next
// word starts a new one; a word that starts before then may still finish on
// the line, up to CELL_GRACE more. A word longer than a whole line breaks
// anywhere, as a long link does. The breaks are <br>s after the space, so the
// cell's text (what highlights and comments are found in) doesn't change.
const CELL_WRAP = 50;
const CELL_GRACE = 10;

function breakCellLines(cell) {
	const max = CELL_WRAP + CELL_GRACE;
	const doc = cell.ownerDocument;
	const walker = doc.createTreeWalker(cell, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
	const texts = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		if (n.nodeType === 1 && (n.tagName === "BR" || n.tagName === "PRE")) texts.push(n);
		else if (n.nodeType === 3 && !n.parentElement.closest("pre")) texts.push(n);
	}
	let col = 0;
	for (const node of texts) {
		if (node.nodeType === 1) {
			col = 0;
			continue;
		}
		const parts = node.data.split(/(\s+)/);
		const out = doc.createDocumentFragment();
		let run = "";
		for (const w of parts) {
			if (!w) continue;
			if (/^\s/.test(w)) {
				run += w;
				col += 1;
				continue;
			}
			if (col > 0 && (col >= CELL_WRAP || col + w.length > max)) {
				out.append(run, doc.createElement("br"));
				run = "";
				col = 0;
			}
			if (w.length > max) {
				out.append(run, Object.assign(doc.createElement("span"), { className: "cell-long", textContent: w }));
				run = "";
				col = w.length % max;
			} else {
				run += w;
				col += w.length;
			}
		}
		out.append(run);
		node.replaceWith(out);
	}
}

// A typed marker: dotted numbers ("1.1." / "2.3.1"), roman numerals or a single
// letter, closed by "." or ")". A lone "1." is markdown's own list already.
const TYPED_MARKER_RE = /^\s*((?:\d+\.)+\d+\.|[ivxlcdm]{1,6}[.)]|[IVXLCDM]{1,6}[.)]|[a-zA-Z][.)])\s+(?=\S)/;

function emptyItem(li) {
	const copy = li.cloneNode(true);
	copy.querySelectorAll("ul, ol").forEach((l) => l.remove());
	// An empty task ("- [ ]") reaches here as the literal text "[ ]".
	const text = copy.textContent.trim().replace(/^\[[ xX]?\]$/, "");
	return !text && !copy.querySelector("img") && !li.querySelector(":scope > ul li, :scope > ol li");
}

function markerDepth(marker) {
	const dotted = /^(\d+(?:\.\d+)+)\.$/.exec(marker);
	return dotted ? dotted[1].split(".").length - 1 : 0;
}

/** A <p>'s lines (split at <br>) as fragments, or null if one isn't a typed item. */
function typedLines(p) {
	const lines = [[]];
	for (const node of Array.from(p.childNodes)) {
		if (node.nodeName === "BR") lines.push([]);
		else lines[lines.length - 1].push(node);
	}
	const items = [];
	for (const nodes of lines) {
		const first = nodes.find((n) => n.nodeType !== 3 || n.textContent.trim());
		if (!first) continue;
		if (first.nodeType !== 3) return null;
		const m = TYPED_MARKER_RE.exec(first.textContent);
		if (!m) return null;
		items.push({ marker: m[1], nodes, first, cut: m[0].length });
	}
	return items.length ? items : null;
}

// Merges and colors a rendered table's cells, as the editor does
// (models/markdown-schema.js). A merged cell keeps any text from the cells
// it covers.
function applyTableLayout(table, layout) {
	if (!hasTableLayout(layout)) return;
	applyWidths(table, layout.widths);
	const grid = Array.from(table.rows, (tr) => Array.from(tr.cells));
	const width = Math.max(0, ...grid.map((line) => line.length));
	const owner = mergeOwners(layout, grid.length, width);
	grid.forEach((line, r) => {
		for (let c = 0; c < line.length; c++) {
			const span = owner[r][c];
			const cell = line[c];
			if (span && (span.r !== r || span.c !== c)) {
				const anchor = grid[span.r][span.c];
				if (anchor && cell.textContent.trim()) anchor.append(" ", ...cell.childNodes);
				cell.remove();
				continue;
			}
			if (span) {
				cell.rowSpan = span.h;
				cell.colSpan = span.w;
			}
			const color = layoutColor(layout, r, c, span ? span.h : 1, span ? span.w : 1);
			if (color) cell.dataset.color = color;
			// A row's or cell's own alignment, over or beside the column's (its `align`).
			const align = layoutAlign(layout, r, c, cell.getAttribute("align"));
			if (align && align !== cell.getAttribute("align")) cell.setAttribute("align", align);
		}
	});
	growHead(table, owner);
}

// A browser cuts a cell merged down at the end of its <thead>, and the next row's
// cells slide left under it. So the rows a header cell reaches join the head.
function growHead(table, owner) {
	if (!table.tHead) return;
	const rows = Array.from(table.rows);
	const start = table.tHead.rows.length;
	let end = start;
	for (let r = 0; r < end; r++) for (const span of owner[r]) if (span) end = Math.max(end, span.r + span.h);
	table.tHead.append(...rows.slice(start, end));
}

// Columns dragged wider or narrower in the editor: a <colgroup>, sized the
// way prosemirror-tables sizes the editor's, so both look the same.
function applyWidths(table, widths) {
	const width = Math.max(0, ...Array.from(table.rows, (tr) => Array.from(tr.cells).reduce((n, td) => n + (td.colSpan || 1), 0)));
	if (!width || !Object.keys(widths).length) return;
	const group = document.createElement("colgroup");
	let total = 0;
	let fixed = true;
	for (let c = 0; c < width; c++) {
		const col = document.createElement("col");
		if (widths[c]) col.style.width = `${widths[c]}px`;
		else fixed = false;
		total += widths[c] || 120;
		group.append(col);
	}
	table.prepend(group);
	table.classList.add("table--sized");
	if (fixed) table.style.width = `${total}px`;
	table.style.minWidth = `${total}px`;
}

/** A paragraph that is only two or more pictures (each alone or in its link), with line breaks between. */
function isBadgeRow(p) {
	let pics = 0;
	for (const node of p.childNodes) {
		if (node.nodeType === Node.TEXT_NODE) {
			if (node.data.trim()) return false;
			continue;
		}
		if (node.nodeName === "BR") continue;
		const pic = node.nodeName === "IMG" ? node : node.nodeName === "A" && node.children.length === 1 && !node.textContent.trim() ? node.querySelector(":scope > img") : null;
		if (!pic) return false;
		pics++;
	}
	return pics >= 2;
}

function tidyBlocks(html, smartCheckboxes) {
	if (!/<li|<p|<table|<blockquote/i.test(html)) return html;
	const tpl = document.createElement("template");
	tpl.innerHTML = html;
	const root = tpl.content;
	// A lettered or Roman list (utils/letter-lists.js): its items carry a tag
	// saying how it counts; the list takes that as its type.
	if (html.includes(LIST_TAG)) {
		root.querySelectorAll("ol > li").forEach((li) => {
			const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
			for (let t = walker.nextNode(); t; t = walker.nextNode()) {
				if (!t.data.trim() && !t.data.includes(LIST_TAG)) continue;
				const m = LIST_TAG_RE.exec(t.data.replace(/^\s+/, ""));
				if (m) {
					const kind = { a: "lower-alpha", A: "upper-alpha", i: "lower-roman", I: "upper-roman" }[m[1]];
					li.parentElement.setAttribute("type", m[1]);
					li.parentElement.dataset.kind = kind;
					t.data = t.data.replace(/^\s*\uE000[aAiI]/, "");
				}
				break;
			}
		});
	}
	// Deepest first, so a list emptied of its items goes too.
	Array.from(root.querySelectorAll("li")).reverse().forEach((li) => {
		if (emptyItem(li)) li.remove();
	});
	root.querySelectorAll("ul, ol").forEach((list) => {
		if (!list.querySelector("li")) list.remove();
	});
	// A README's badges (stars, forks, Discord…) written one per line: each sat on a
	// line of its own. A paragraph of only linked pictures piles them in one row.
	root.querySelectorAll("p").forEach((p) => {
		if (isBadgeRow(p)) {
			p.querySelectorAll("br").forEach((br) => br.remove());
			p.classList.add("badge-row");
		}
	});
	// A footnote mark (`[1](#fn-1)`) is a button in the reader (views/reader/
	// footnotes.js), its note the first item of the last numbered list; a mark
	// whose note is gone is just its number.
	const notes = [...root.children].filter((el) => el.tagName === "OL").at(-1);
	let footnotes = 0;
	root.querySelectorAll('a[href^="#fn-"]').forEach((a) => {
		const n = /^#fn-(\d+)$/.exec(a.getAttribute("href"))?.[1];
		const note = n && notes?.children[n - 1];
		if (!note) return a.replaceWith(a.textContent);
		note.dataset.note = n;
		footnotes++;
		const mark = document.createElement("button");
		mark.type = "button";
		mark.className = "footnote-ref";
		mark.dataset.footnote = n;
		mark.setAttribute("aria-label", `Note ${n}`);
		mark.textContent = n;
		a.replaceWith(mark);
	});
	// The notes themselves: small, under a short line, with the switch that
	// folds them (views/footnotes-fold.js). Moved to the very end if anything
	// was written after them.
	if (footnotes) {
		const rule = notes.previousElementSibling?.tagName === "HR" ? notes.previousElementSibling : null;
		notes.classList.add("footnotes");
		const toggle = footnotesToggleEl(notes.children.length, root.ownerDocument);
		if (rule) {
			rule.classList.add("footnotes-rule");
			rule.after(toggle);
		} else notes.before(toggle);
		if (notes.nextElementSibling) root.append(...[rule, toggle, notes].filter(Boolean));
	}
	// A checklist item lays its box and text out in two columns; its words
	// (and any bold or code in them) go in one span, so the grid sees one
	// text item instead of putting each piece in its own cell.
	root.querySelectorAll('li > p:first-child > input[type="checkbox"]:first-child').forEach((box) => {
		const p = box.parentElement;
		const first = box.nextSibling;
		if (first?.nodeType === 3) first.textContent = first.textContent.trimStart();
		p.before(box);
	});
	root.querySelectorAll('li > input[type="checkbox"]').forEach((box) => {
		const li = box.parentElement;
		let span = null;
		for (const node of Array.from(li.childNodes)) {
			if (node === box || /^(UL|OL|P|DIV|PRE|BLOCKQUOTE|TABLE|FIGURE|H[1-6])$/.test(node.nodeName)) {
				span = null;
				continue;
			}
			if (!span) {
				if (node.nodeType === 3 && !node.textContent.trim()) continue;
				if (node.nodeType === 3) node.textContent = node.textContent.replace(/^\s+/, "");
				span = document.createElement("span");
				span.className = "task-text";
				node.before(span);
			}
			span.append(node);
		}
	});
	// A quote whose first line is `[!icon]` is a callout (models/markdown-schema.js).
	root.querySelectorAll("blockquote").forEach((quote) => {
		const p = quote.firstElementChild;
		const first = p?.tagName === "P" ? p.firstChild : null;
		const m = first?.nodeType === 3 ? /^\[!([^\]\s]{1,40})\][ \t]*/.exec(first.textContent) : null;
		if (!m) return;
		first.textContent = first.textContent.slice(m[0].length);
		if (!first.textContent && first.nextSibling?.nodeName === "BR") first.nextSibling.remove();
		if (!p.textContent.trim() && !p.querySelector("img")) p.remove();
		const look = parseCalloutMarker(m[1]);
		const box = document.createElement("div");
		box.className = "callout";
		if (look.color) box.dataset.color = look.color;
		const custom = calloutColorStyle(look.color);
		if (custom) box.style.cssText = custom;
		const icon = document.createElement("span");
		icon.className = "callout__icon";
		icon.setAttribute("aria-hidden", "true");
		// A Lucide name is drawn by views/icons/lucide-set.js; anything else is an emoji.
		if (isLucideIcon(look.icon)) icon.dataset.lucide = look.icon;
		else icon.textContent = look.icon;
		const body = document.createElement("div");
		body.className = "callout__body";
		body.append(...quote.childNodes);
		box.append(icon, body);
		quote.replaceWith(box);
	});
	// A picture at the width its site showed it (utils/picture-width.js).
	root.querySelectorAll('img[src*="#width="]').forEach((img) => {
		const width = pictureWidth(img.getAttribute("src"));
		if (width) img.setAttribute("width", width);
	});
	// A captioned picture (`![](src "caption")`, the editor's Caption button).
	// A picture's layout and width, `{: .left width=40%}` right after it
	// (models/picture-layout.js): taken off the words and put on the picture
	// (its caption's figure, below; the reader's frame, views/reader/pictures.js).
	root.querySelectorAll("img").forEach((img) => {
		const next = img.nextSibling;
		const mark = next && next.nodeType === 3 ? readMark(next.textContent) : null;
		if (!mark) return;
		next.textContent = next.textContent.slice(mark.length).replace(/^[ \t]+/, "");
		if (!next.textContent) next.remove();
		if (mark.layout) img.dataset.layout = mark.layout;
		if (mark.width) sizePicture(img, mark.width);
	});
	root.querySelectorAll("img[title]").forEach((img) => {
		const caption = img.getAttribute("title").trim();
		if (!caption) return;
		const figure = document.createElement("figure");
		const text = document.createElement("figcaption");
		text.textContent = caption;
		const p = img.parentElement;
		const alone = p && p.tagName === "P" && p.childNodes.length === 1;
		(alone ? p : img).replaceWith(figure);
		figure.append(img, text);
		if (img.dataset.layout) figure.dataset.layout = img.dataset.layout;
		if (img.dataset.width) sizePicture(figure, img.dataset.width);
	});
	// A table's options (models/markdown-schema.js): an all-empty header row
	// is no header; `{: .header-col .pin-row .pin-col}` under it marks a
	// header column and which headers stay in view as it scrolls, and keeps
	// its merged cells and colors (utils/table-layout.js), and a smart table's
	// column types.
	let smartIndex = 0;
	root.querySelectorAll("table").forEach((table) => {
		const head = table.querySelector("thead");
		if (head && !head.textContent.trim() && !head.querySelector("img")) head.remove();
		const next = table.nextElementSibling;
		const m = next && next.tagName === "P" ? TABLE_OPTIONS_RE.exec(next.textContent.trim()) : null;
		if (!m) return;
		next.remove();
		const names = m[1].split(/\s+/).filter(Boolean);
		if (names.includes(".header-col")) {
			table.classList.add("table--header-col");
			table.querySelectorAll("tbody tr").forEach((tr) => {
				const td = tr.firstElementChild;
				if (!td || td.tagName !== "TD") return;
				const th = document.createElement("th");
				th.scope = "row";
				for (const attr of td.attributes) th.setAttribute(attr.name, attr.value);
				th.append(...td.childNodes);
				td.replaceWith(th);
			});
		}
		if (names.includes(".pin-row") && table.querySelector("thead")) table.classList.add("table--pin-row");
		if (names.includes(".pin-col") && names.includes(".header-col")) table.classList.add("table--pin-col");
		// Last: the header column above counts on each row's first cell being column 0.
		if (names.includes(".fill")) {
			table.classList.add("table--fill");
			table.style.setProperty("--cols", Math.max(1, ...Array.from(table.rows, (tr) => tr.cells.length)));
		}
		applyTableLayout(table, readTableLayout(names));
		// A smart table's columns are typed (models/smart-table.js): chips, dates, the Calculate row.
		const smart = m[2] && decodeSmart(m[2]);
		if (smart && table.tHead) drawSmartTable(table, smart, smartCheckboxes ? smartIndex++ : null);
	});
	root.querySelectorAll("th, td").forEach(breakCellLines);
	root.querySelectorAll("table").forEach((table) => {
		const wrap = document.createElement("div");
		wrap.className = "table-wrap";
		wrap.tabIndex = 0;
		wrap.setAttribute("role", "region");
		wrap.setAttribute("aria-label", "Table");
		table.replaceWith(wrap);
		wrap.append(table);
	});
	let list = null;
	for (const p of Array.from(root.querySelectorAll("p"))) {
		const items = typedLines(p);
		if (!items) {
			list = null;
			continue;
		}
		const prev = p.previousElementSibling;
		// "1.1." items and "ii." items under each other are two lists, not one.
		const family = /^\d/.test(items[0].marker) ? "number" : /^[ivxlcdm]+[.)]$/i.test(items[0].marker) ? "roman" : "letter";
		if (!list || prev !== list || list.dataset.family !== family) {
			list = document.createElement("ol");
			list.className = "typed-list";
			list.dataset.family = family;
			p.before(list);
		}
		for (const it of items) {
			const li = document.createElement("li");
			li.style.setProperty("--depth", String(markerDepth(it.marker)));
			const mark = document.createElement("span");
			mark.className = "typed-list__marker";
			mark.setAttribute("aria-hidden", "true");
			mark.textContent = it.marker;
			const text = document.createElement("span");
			text.className = "typed-list__text";
			it.first.textContent = it.first.textContent.slice(it.cut);
			text.append(...it.nodes);
			// Screen readers hear the marker once, as part of the item.
			const sr = document.createElement("span");
			sr.className = "sr-only";
			sr.textContent = `${it.marker} `;
			li.append(mark, sr, text);
			list.append(li);
		}
		p.remove();
	}
	return tpl.innerHTML;
}

// A quote card: a note whose whole body is a quotation, smart or lazy
//   "I love you!"        “I love you!”        „Ich liebe dich!“   «Je t'aime!»
// optionally followed by a line naming who said it, after any dash, with or
// without a space:
//   —Kyle   — Kyle   – Kyle   -Kyle   - Kyle   --Kyle   ―Kyle
// It renders as a pull-quote instead of plain markdown. The quote marks must
// bookend the note, not just a quoted phrase inside it. Marks doubled up
// (““…””, as a quote copied out of a quote card and quoted again) count once.
const OPEN_QUOTES = "\"“”„‟«»‹›「『";
const CLOSE_QUOTES = "\"“”‟«»‹›」』";
// A line that only spaces things out: blank, "<br />", or the editor's lone "\".
const SPACER = /^(?:<br\s*\/?>|\\|&nbsp;|&#x20;)?$/i;
// "—Kyle", "- Kyle", "--Kyle" (the editor may have saved a leading "-" as "\-").
const AUTHOR_LINE = /^\\?(?:[-‐‑‒–—―−]{1,3}|~)[ \t]*(\S.*)$/;

/** The quote and who said it, when the whole note is a quotation; otherwise null. */
export function parseQuoteNote(md) {
	if (!md) return null;
	const { text, putBack } = holdPictures(md);
	const lines = text
		.trim()
		.split(/\r?\n/)
		// The editor's hard breaks ("…\" or "…<br />" at a line's end), and a "\" it put before a quote mark.
		.map((l) => l.replace(/(?:\\|<br\s*\/?>)\s*$/i, "").replace(/\\(["“”])/g, "$1").trim())
		.filter((l) => !SPACER.test(l));
	if (!lines.length) return null;
	let author = "";
	const by = lines.length > 1 && AUTHOR_LINE.exec(lines[lines.length - 1]);
	if (by) {
		author = by[1].trim();
		lines.pop();
	}
	let quote = lines.join("\n");
	if (!OPEN_QUOTES.includes(quote[0]) || !CLOSE_QUOTES.includes(quote[quote.length - 1])) return null;
	while (quote.length >= 2 && OPEN_QUOTES.includes(quote[0]) && CLOSE_QUOTES.includes(quote[quote.length - 1])) quote = quote.slice(1, -1).trim();
	// Two quoted lines one under the other ("Hi" / "Bye") are a note of quotes, not one quote.
	if (!quote || /["“”«»„]\s*\n\s*["“”«»„]/.test(quote)) return null;
	return { quote: putBack(quote), author };
}

/** A quotation as a note's markdown: "the quote", then "— who" when someone said it. */
export function quoteNoteMarkdown(quote, author = "") {
	return `"${quote.trim()}"${author ? `\n— ${author.trim()}` : ""}`;
}

export function quoteNoteToCardHTML({ quote, author }) {
	const quoteHTML = purify(marked.parseInline(quote));
	const authorHTML = author ? purify(marked.parseInline(author)) : "";
	// A long quote is set a size smaller in the reader, so it still fits the screen.
	const long = quote.length > 220 ? " card__quote-text--long" : "";
	return addColorSwatches(
		[
			`<p class="card__quote-text${long}">“${quoteHTML}”</p>`,
			authorHTML ? `<p class="card__quote-author">— ${authorHTML}</p>` : "",
		].join(""),
	);
}

// A note whose whole body is images (and nothing else) renders as an image
// card — one image fills the card, two or more make a gallery.
const IMAGE_RE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"((?:[^"\\]|\\.)*)")?\s*\)(?:\{:[^}\n]{1,40}\})?/g;
// What may sit between the images: whitespace and the editor's blank-line marks.
const FILLER_RE = /^(?:\s|<br\s*\/?>|&#x20;|&nbsp;|\\)*$/i;

// Asked about every card again and again (drawing it, what kind it is, search's
// suggestions), so each body's answer is remembered; a body with no picture
// at all is a quick no, and so is one with words beside its pictures.
//
// A remembered body stays in memory whole, pictures and all, so the oldest go
// once they add up to IMAGE_NOTE_KNOWN_CHARS: a card being edited leaves one
// behind at every save.
const imageNoteKnown = new Map();
const IMAGE_NOTE_KNOWN_CHARS = 100_000_000;
let imageNoteChars = 0;

export function parseImageNote(md) {
	if (!md || !md.includes("![")) return null;
	if (imageNoteKnown.has(md)) return imageNoteKnown.get(md);
	if (wordsBesidePictures(md)) return null;
	const images = readImageNote(md);
	imageNoteKnown.set(md, images);
	imageNoteChars += md.length;
	for (const old of imageNoteKnown.keys()) {
		if (imageNoteChars <= IMAGE_NOTE_KNOWN_CHARS || old === md) break;
		imageNoteKnown.delete(old);
		imageNoteChars -= old.length;
	}
	return images;
}

/** Whether a letter shows up outside the pictures. It stops at the first, so a long note of photos costs little. */
function wordsBesidePictures(md) {
	const worded = (gap) => /\p{L}/u.test(gap.replace(/<br\s*\/?>|&#x20;|&nbsp;/gi, ""));
	let at = 0;
	for (const m of md.matchAll(IMAGE_RE)) {
		if (worded(md.slice(at, m.index))) return true;
		at = m.index + m[0].length;
	}
	return worded(md.slice(at));
}

function readImageNote(md) {
	const body = trimMarkdown(md);
	const images = [];
	// What is left around the pictures, gathered in the same pass: a second
	// pass over a pasted picture's hundreds of KB doubled the time.
	let rest = "";
	let at = 0;
	for (const m of body.matchAll(IMAGE_RE)) {
		rest += body.slice(at, m.index);
		at = m.index + m[0].length;
		// Older notes (saved by the earlier Milkdown editor) backslash-escape
		// punctuation in the URL (base64's `+` as `\+`); undo it as a
		// markdown renderer would.
		const src = m[2].includes("\\") ? m[2].replace(/\\([!-/:-@[-`{-~])/g, "$1") : m[2];
		if (!/^(?:data:image\/|https?:|blob:)/i.test(src)) return null;
		// Older notes store the image's size ratio in the alt (`![1.00](…)`).
		const caption = (m[3] || "").replace(/\\(.)/g, "$1").trim();
		images.push({ src, alt: /^[\d.]*$/.test(m[1]) ? "" : m[1], caption });
	}
	if (!images.length || !FILLER_RE.test(rest + body.slice(at))) return null;
	return images;
}

// True when a body would show nothing on its card: no text and no image with
// a source. Catches what a plain trim misses — an image block never filled
// (`![1.00]()`), an empty checklist item, a bare heading, `<br />` lines.
//
// It's asked about every card many times over (what kind of card it is, the
// search's suggestions on each letter typed), and rendering a body is slow:
// with hundreds of cards it froze the page. So the answer for each body is
// remembered, and a body with plain words in it is known not to be empty
// without rendering it at all.
const emptyKnown = new Map();
const EMPTY_KNOWN_MAX = 5000;

// Markup that may show nothing: tags, entities, pictures, links' addresses.
const QUIET_MARKUP_RE = /<[^>]*>|&#?\w+;|!\[[^\]]*\]\([^)]*\)(?:\{:[^}\n]{1,40}\})?|\]\([^)]*\)/g;
// What the quick look can't judge (a link definition and a comment show
// nothing, though they hold words): those are rendered to be sure.
const UNSURE_RE = /^[ \t]*\[[^\]]+\]:|<!--/m;

export function isEmptyMarkdown(md) {
	md = md || "";
	// Any picture with a source is content. Asked first, so a note of photos is
	// never kept in emptyKnown: a draft saved at every pause left a whole copy
	// of its photos there each time, until the tab ran out of memory.
	if (md.includes("![") && /!\[[^\]]*\]\(\s*<?[^)\s>]/.test(md)) return false;
	let empty = emptyKnown.get(md);
	if (empty === undefined) {
		empty = checkEmpty(md);
		if (emptyKnown.size >= EMPTY_KNOWN_MAX) emptyKnown.clear();
		emptyKnown.set(md, empty);
	}
	return empty;
}

function checkEmpty(md) {
	// An unfilled checklist item (`- [ ]`) renders as the literal "[ ]".
	const body = trimMarkdown(normalizeTasks(md).replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]*$/gm, ""));
	if (!body) return true;
	// A letter or number left once the quiet markup is gone is text on the card.
	if (!UNSURE_RE.test(body) && /[\p{L}\p{N}]/u.test(body.replace(QUIET_MARKUP_RE, " "))) return false;
	const doc = new DOMParser().parseFromString(markdownToCardHTML(body), "text/html");
	if (doc.body.textContent.trim()) return false;
	return !Array.from(doc.querySelectorAll("img")).some((img) => img.getAttribute("src"));
}

// The editor writes each empty paragraph as a literal `<br />` line (and a
// whitespace-only one as `&#x20;`/`&nbsp;`), so a plain .trim() leaves blank
// lines at the start and end of a saved note. Strip those as well.
const BLANK_LINE_RE = /^(?:[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*(?:\r?\n|$))+/i;
const BLANK_ONE_LINE_RE = /^[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*$/i;

// The same blank lines at the end, found by stepping back a line at a time.
// (A regex ending in `$` tries every position of the note: on a long note or
// one with a pasted picture's megabytes of text, that froze the page.)
function dropTrailingBlankLines(md) {
	let end = md.length;
	while (end > 0) {
		const nl = md.lastIndexOf("\n", end - 1);
		if (!BLANK_ONE_LINE_RE.test(md.slice(nl + 1, end))) break;
		if (nl < 0) return "";
		end = nl > 0 && md[nl - 1] === "\r" ? nl - 1 : nl;
	}
	return md.slice(0, end);
}

export function trimMarkdown(md) {
	if (!md) return "";
	// The photos are set aside, and a note with nothing to trim is the same string, not a second copy.
	return aroundPictures(md, trimText);
}

function trimText(md) {
	return dropTrailingBlankLines(dropEmptyItems(md).replace(BLANK_LINE_RE, "")).trim();
}

// A bullet, number or checkbox with nothing after it. A lone "-" right under
// text is a heading underline, not an item, so it's only an item after a blank
// line or another item.
const EMPTY_ITEM_RE = /^[ \t]*(?:[-*+]|\d+[.)])(?:[ \t]+\[[ xX]\])?[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;)?[ \t]*$/i;
const ITEM_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]/;

/** The markdown without empty list items, so they aren't saved. */
export function dropEmptyItems(md) {
	if (!/^[ \t]*(?:[-*+]|\d+[.)])/m.test(md)) return md;
	const lines = md.split("\n");
	const out = [];
	let fence = false;
	for (const line of lines) {
		if (/^[ \t]*(```|~~~)/.test(line)) fence = !fence;
		const prev = out.length ? out[out.length - 1] : "";
		if (!fence && EMPTY_ITEM_RE.test(line) && (!prev.trim() || ITEM_RE.test(prev))) continue;
		out.push(line);
	}
	return out.join("\n");
}

// Sets the Nth `- [ ]` / `- [x]` checkbox (in document order, 0-indexed) in a
// note's raw markdown to checked/unchecked — used to sync a tap on a card's
// rendered checkbox back into the stored source.
// Empty items aren't shown (tidyBlocks), so they don't count. Boxes inside a
// callout or quote (`> - [ ] …`) count, as they show; lines inside a code
// block don't, as they show as code.
const TICK_RE = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\]([ \t]+)(?=\S)/;
const TICK_FENCE_RE = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})(.*)$/;
export function setCheckboxInMarkdown(md, index, checked) {
	let count = -1;
	// The mark that opened the code block we are in, or "" outside one. Only a
	// line of the same mark, at least as long and with nothing after it, closes
	// it, as the cards' markdown reader does, so a ~~~ line inside ``` is code.
	let fence = "";
	return normalizeTasks(md)
		.split("\n")
		.map((line) => {
			const f = TICK_FENCE_RE.exec(line);
			if (!fence) {
				if (f && !(f[1][0] === "`" && f[2].includes("`"))) fence = f[1];
			} else {
				if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = "";
				return line;
			}
			if (fence) return line;
			return line.replace(TICK_RE, (match, prefix, mark, spacing) => {
				count++;
				if (count !== index) return match;
				return `${prefix}[${checked ? "x" : " "}]${spacing}`;
			});
		})
		.join("\n");
}

// ── Checklists ────────────────────────────────────────────────────────────

const TASK_RE = /^([ \t]*)[-*+][ \t]+\[([ xX])\]/;

// A few lines of plain text may sit above the checkboxes, saying what the
// list is for ("Things I should buy today:"), when more checkboxes follow.
const INTRO_LINES = 3;
const TASKS_AFTER_INTRO = 3;

/**
 * A checklist note: it has checkboxes, and every other line is a heading, a
 * plain bullet or blank, apart from a short line or two at the very top
 * above several checkboxes. A journal entry with one checkbox in it isn't one.
 */
export function isChecklistMarkdown(md) {
	let tasks = 0;
	let intro = 0;
	for (const line of normalizeTasks(holdPictures(md || "").text).split("\n")) {
		if (TASK_RE.test(line)) tasks++;
		else if (!line.trim() || /^[ \t]*(?:#{1,6}[ \t]|[-*+][ \t]|<br\s*\/?>\s*$)/i.test(line)) continue;
		else if (tasks === 0 && intro < INTRO_LINES) intro++;
		else return false;
	}
	return intro ? tasks >= TASKS_AFTER_INTRO && tasks > intro : tasks > 0;
}

/**
 * The markdown with ticked items moved below unticked ones in each run of
 * checkboxes (at every depth). An item takes the lines indented under it
 * along, and items otherwise keep their order.
 */
export function sortChecklistMarkdown(md) {
	const lines = normalizeTasks(md).split("\n");
	const indent = (line) => /^[ \t]*/.exec(line)[0].replace(/\t/g, "    ").length;
	const sortRange = (from, to) => {
		const out = [];
		let i = from;
		while (i < to) {
			if (!TASK_RE.test(lines[i])) {
				out.push(lines[i++]);
				continue;
			}
			// A run of sibling task items at this depth.
			const depth = indent(lines[i]);
			const items = [];
			while (i < to) {
				const t = TASK_RE.exec(lines[i]);
				if (!t || indent(lines[i]) !== depth) break;
				let end = i + 1;
				while (end < to && lines[end].trim() && indent(lines[end]) > depth) end++;
				items.push({ checked: t[2] !== " ", lines: [lines[i], ...sortRange(i + 1, end)] });
				i = end;
			}
			for (const it of [...items.filter((x) => !x.checked), ...items.filter((x) => x.checked)]) out.push(...it.lines);
		}
		return out;
	};
	return sortRange(0, lines.length).join("\n");
}
