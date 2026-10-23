// Highlights on a card in the reader. The card's markdown is never touched:
// each highlight keeps the text it covers plus a little of the text around
// it, and is found again in the rendered card each time it opens (so it
// survives small edits elsewhere, and quietly drops out if its text is gone).

export const HIGHLIGHT_COLORS = ["yellow", "orange", "green", "blue", "purple", "pink"];
const CONTEXT = 32;

function textNodes(root) {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const list = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) list.push(n);
	return list;
}

/** Where `range` starts and ends in the root's text, or null when it reaches outside. */
function rangeOffsets(root, range) {
	if (!root.contains(range.commonAncestorContainer)) return null;
	const before = document.createRange();
	before.setStart(root, 0);
	before.setEnd(range.startContainer, range.startOffset);
	const start = before.toString().length;
	return { start, end: start + range.toString().length };
}

/** A new highlight for the selected `range` in `root`, or null if it's only whitespace. */
export function highlightFromRange(root, range, color) {
	const at = rangeOffsets(root, range);
	if (!at) return null;
	const full = root.textContent;
	let { start, end } = at;
	while (start < end && /\s/.test(full[start])) start++;
	while (end > start && /\s/.test(full[end - 1])) end--;
	if (start === end) return null;
	return {
		color,
		text: full.slice(start, end),
		prefix: full.slice(Math.max(0, start - CONTEXT), start),
		suffix: full.slice(end, end + CONTEXT),
		start,
	};
}

// How many characters of `a`'s end match `b`'s end (or starts, with `fromStart`).
function overlap(a, b, fromStart) {
	let i = 0;
	const n = Math.min(a.length, b.length);
	if (fromStart) while (i < n && a[i] === b[i]) i++;
	else while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
	return i;
}

/** Where `h` sits in `full` now: the copy of its text whose surroundings match best. */
function locate(full, h) {
	let best = -1;
	let bestScore = -1;
	for (let i = full.indexOf(h.text); i >= 0; i = full.indexOf(h.text, i + 1)) {
		const score =
			overlap(full.slice(Math.max(0, i - CONTEXT), i), h.prefix || "", false) +
			overlap(full.slice(i + h.text.length, i + h.text.length + CONTEXT), h.suffix || "", true);
		const nearer = best >= 0 && Math.abs(i - (h.start || 0)) < Math.abs(best - (h.start || 0));
		if (score > bestScore || (score === bestScore && nearer)) {
			best = i;
			bestScore = score;
		}
	}
	return best;
}

function wrap(root, start, end, h) {
	let pos = 0;
	for (const node of textNodes(root)) {
		const len = node.data.length;
		const from = Math.max(start, pos);
		const to = Math.min(end, pos + len);
		pos += len;
		if (from >= to || !node.data.slice(from - (pos - len), to - (pos - len)).trim()) continue;
		let piece = node;
		const offset = from - (pos - len);
		if (offset > 0) piece = piece.splitText(offset);
		if (to - from < piece.data.length) piece.splitText(to - from);
		const mark = document.createElement("mark");
		mark.className = `hl hl--${h.color}`;
		mark.dataset.hl = h.id;
		piece.replaceWith(mark);
		mark.append(piece);
	}
}

/** Marks each highlight that can still be found in `root`. */
export function applyHighlights(root, highlights) {
	const full = root.textContent;
	for (const h of highlights || []) {
		const at = locate(full, h);
		if (at >= 0) wrap(root, at, at + h.text.length, h);
	}
}

/** Highlights from a backup or another device, cleaned up; [] if none. */
export function normalizeHighlights(list) {
	if (!Array.isArray(list)) return [];
	return list
		.filter((h) => h && typeof h.id === "string" && typeof h.text === "string" && h.text)
		.map((h) => ({
			id: h.id,
			color: HIGHLIGHT_COLORS.includes(h.color) ? h.color : HIGHLIGHT_COLORS[0],
			text: h.text,
			prefix: typeof h.prefix === "string" ? h.prefix : "",
			suffix: typeof h.suffix === "string" ? h.suffix : "",
			start: Number.isFinite(h.start) ? h.start : 0,
			createdAt: typeof h.createdAt === "string" ? h.createdAt : "",
		}));
}
