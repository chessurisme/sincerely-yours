// Comments on passages.
//
// A comment keeps the passage it's about: the quoted text plus a little on
// either side, so the right spot is found again if the same words come up
// twice. Offsets count the card's text the way Range.toString() does (every
// text node, nothing between them), both when a comment is made and when the
// passage is marked again.
import { CONTEXT_CHARS } from "../../models/note-schema.js";
import { readerBody } from "./elements.js";

function textOffset(root, node, offset) {
	const r = document.createRange();
	r.setStart(root, 0);
	r.setEnd(node, offset);
	return r.toString().length;
}

/** The selected passage as { quote, prefix, suffix }, or null. */
export function anchorFor(range) {
	if (!readerBody.contains(range.commonAncestorContainer)) return null;
	const full = readerBody.textContent;
	let start = textOffset(readerBody, range.startContainer, range.startOffset);
	let end = textOffset(readerBody, range.endContainer, range.endOffset);
	while (start < end && /\s/.test(full[start])) start++;
	while (end > start && /\s/.test(full[end - 1])) end--;
	if (end <= start) return null;
	return {
		quote: full.slice(start, end),
		prefix: full.slice(Math.max(0, start - CONTEXT_CHARS), start),
		suffix: full.slice(end, end + CONTEXT_CHARS),
	};
}

/** Where a comment's passage starts in `full`, or -1 if it's gone. */
export function locate(full, { quote, prefix = "", suffix = "" }) {
	if (!quote) return -1;
	let best = -1;
	let bestScore = -1;
	for (let i = full.indexOf(quote); i !== -1; i = full.indexOf(quote, i + 1)) {
		let score = 0;
		const before = full.slice(0, i);
		while (score < prefix.length && before[before.length - 1 - score] === prefix[prefix.length - 1 - score]) score++;
		const after = full.slice(i + quote.length);
		let s2 = 0;
		while (s2 < suffix.length && after[s2] === suffix[s2]) s2++;
		if (score + s2 > bestScore) {
			best = i;
			bestScore = score + s2;
		}
	}
	return best;
}

/** Wrap [start, end) of the card's text in marks for comment `id`. */
export function markPassage(start, end, id) {
	const walk = document.createTreeWalker(readerBody, NodeFilter.SHOW_TEXT);
	const hits = [];
	let at = 0;
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		const len = node.data.length;
		const from = Math.max(start, at);
		const to = Math.min(end, at + len);
		if (from < to && node.data.slice(from - at, to - at).trim()) hits.push([node, from - at, to - at]);
		at += len;
		if (at >= end) break;
	}
	hits.forEach(([node, a, b], i) => {
		let target = node;
		if (b < target.data.length) target.splitText(b);
		if (a > 0) target = target.splitText(a);
		const mark = document.createElement("mark");
		mark.className = "comment-mark";
		mark.dataset.comment = id;
		if (i === 0) {
			mark.tabIndex = 0;
			mark.setAttribute("role", "button");
			mark.setAttribute("aria-label", "Commented passage. Open the comment");
		}
		target.replaceWith(mark);
		mark.append(target);
	});
	return hits.length > 0;
}
