// Whether text pasted into the editor is Markdown written as plain text (a
// table, headings, a list, a quote, code, bold or a link), so the editor reads
// it as Markdown instead of putting the marks in as they are. Copied from a
// page or a rich editor the clipboard carries that formatting as HTML too, and
// the HTML wins (`richHtml`); a code editor's or a plain text app's HTML is only
// colored lines, so the Markdown is read then.

const BLOCK_SIGNS = [
	/^\s*\|.*\|\s*$\n^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/m, // a table: a row, then its rule
	/^#{1,6}[ \t]+\S/m, // a heading
	/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\S/m, // a list
	/^>[ \t]?\S/m, // a quote or callout
	/^(?:```|~~~)/m, // a code block
	/^\$\$\s*$/m, // a block of math
	/^(?:\*\s*){3,}$|^(?:-\s*){3,}$/m, // a line across
];
const INLINE_SIGNS = [
	/\*\*[^*\n]+\*\*|__[^_\n]+__/, // bold
	/!?\[[^\]\n]+\]\([^)\s]+\)/, // a link or a picture
	/==[^=\n]+==/, // a highlight
	/~~[^~\n]+~~/, // struck through
	/`[^`\n]+`/, // code
	/\[\[[^[\]\n]+\]\]/, // a link to a note
];

/** True when plain text reads as Markdown. */
export function looksLikeMarkdown(text) {
	if (!text || !text.trim()) return false;
	const t = text.replace(/\r\n?/g, "\n");
	return BLOCK_SIGNS.some((re) => re.test(t)) || INLINE_SIGNS.some((re) => re.test(t));
}

/** True when the clipboard's HTML carries its own formatting (from a web page, a doc or a rich editor). */
export function richHtml(html) {
	if (!html) return false;
	return /<(?:table|ul|ol|li|h[1-6]|blockquote|img|strong|b|em|i|a|pre|hr)\b/i.test(html);
}
