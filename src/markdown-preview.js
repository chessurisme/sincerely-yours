// Renders a note's markdown body to sanitized HTML for the card view, so
// bullets, checklists, and images show as themselves rather than raw syntax.
import DOMPurify from "dompurify";
import { marked } from "marked";
import { addColorSwatches } from "./color-swatch.js";

// `==text==` (highlight-mark.js) and `++text++` (underline-mark.js) are the
// body editor's own markdown syntax for marks GFM doesn't have — marked needs
// matching inline extensions so cards render them as <mark>/<u> instead of
// leaving the literal delimiters in the text.
marked.use({
	gfm: true,
	breaks: true,
	extensions: [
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
	],
});

export function markdownToCardHTML(md) {
	if (!md) return "";
	const html = marked.parse(md);
	return addColorSwatches(DOMPurify.sanitize(html, { ADD_ATTR: ["checked", "disabled"] }));
}

// A note whose whole body is one quoted line — optionally followed by a
// "-Author" / "–Author" / "—Author" line — renders as a pull-quote instead
// of plain markdown. Matches the entire trimmed body, so it only kicks in
// when the quote marks bookend the note, not just a quoted phrase inside it.
const QUOTE_NOTE_RE = /^"([\s\S]*)"[ \t]*(?:\r?\n[ \t]*[-–—][ \t]*(.+))?$/;

export function parseQuoteNote(md) {
	if (!md) return null;
	const m = QUOTE_NOTE_RE.exec(md.trim());
	if (!m) return null;
	const quote = m[1].trim();
	if (!quote) return null;
	return { quote, author: m[2] ? m[2].trim() : "" };
}

export function quoteNoteToCardHTML({ quote, author }) {
	const quoteHTML = DOMPurify.sanitize(marked.parseInline(quote));
	const authorHTML = author ? DOMPurify.sanitize(marked.parseInline(author)) : "";
	return addColorSwatches(
		[
			`<p class="card__quote-text">“${quoteHTML}”</p>`,
			authorHTML ? `<p class="card__quote-author">— ${authorHTML}</p>` : "",
		].join(""),
	);
}

// A note whose whole body is images (and nothing else) renders as an image
// card — one image fills the card, two or more make a gallery.
const IMAGE_RE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
// What may sit between the images: whitespace and the editor's blank-line marks.
const FILLER_RE = /^(?:\s|<br\s*\/?>|&#x20;|&nbsp;|\\)*$/i;

export function parseImageNote(md) {
	if (!md) return null;
	const body = trimMarkdown(md);
	const images = [];
	for (const m of body.matchAll(IMAGE_RE)) {
		// Older notes (saved by the earlier Milkdown editor) backslash-escape
		// punctuation in the URL (base64's `+` as `\+`); undo it as a
		// markdown renderer would.
		const src = m[2].replace(/\\([!-/:-@[-`{-~])/g, "$1");
		if (!/^(?:data:image\/|https?:|blob:)/i.test(src)) return null;
		// Older notes store the image's size ratio in the alt (`![1.00](…)`).
		images.push({ src, alt: /^[\d.]*$/.test(m[1]) ? "" : m[1] });
	}
	if (!images.length || !FILLER_RE.test(body.replace(IMAGE_RE, ""))) return null;
	return images;
}

// True when a body would show nothing on its card: no text and no image with
// a source. Catches what a plain trim misses — an image block never filled
// (`![1.00]()`), an empty checklist item, a bare heading, `<br />` lines.
export function isEmptyMarkdown(md) {
	// An unfilled checklist item (`- [ ]`) renders as the literal "[ ]".
	const body = trimMarkdown((md || "").replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]*$/gm, ""));
	if (!body) return true;
	// Any image with a source is content — and skips rendering megabytes of
	// base64 on every keystroke.
	if (/!\[[^\]]*\]\(\s*<?[^)\s>]/.test(body)) return false;
	const doc = new DOMParser().parseFromString(markdownToCardHTML(body), "text/html");
	if (doc.body.textContent.trim()) return false;
	return !Array.from(doc.querySelectorAll("img")).some((img) => img.getAttribute("src"));
}

// The editor writes each empty paragraph as a literal `<br />` line (and a
// whitespace-only one as `&#x20;`/`&nbsp;`), so a plain .trim() leaves blank
// lines at the start and end of a saved note. Strip those as well.
const BLANK_LINE_RE = /^(?:[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*(?:\r?\n|$))+/i;
const TRAILING_BLANK_RE = /(?:(?:^|\r?\n)[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*)+$/i;

export function trimMarkdown(md) {
	if (!md) return "";
	return md.replace(BLANK_LINE_RE, "").replace(TRAILING_BLANK_RE, "").trim();
}

// Sets the Nth `- [ ]` / `- [x]` checkbox (in document order, 0-indexed) in a
// note's raw markdown to checked/unchecked — used to sync a tap on a card's
// rendered checkbox back into the stored source.
export function setCheckboxInMarkdown(md, index, checked) {
	let count = -1;
	return md.replace(/^(\s*[-*+]\s+)\[([ xX])\](\s+)/gm, (match, prefix, mark, spacing) => {
		count++;
		if (count !== index) return match;
		return `${prefix}[${checked ? "x" : " "}]${spacing}`;
	});
}
