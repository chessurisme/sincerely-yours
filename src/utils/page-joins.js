// A PDF is read page by page, so a paragraph that runs past the foot of a page comes
// back cut in two. This puts the halves together. What is joined, and what never is:
// docs/wiki/reader.md.

// Marker marks where things start with empty anchors: no words, so not text.
const ANCHOR_RE = /<span id="[^"]*"><\/span>/g;
const LIST_RE = /^\s*(?:[-*+•]|\d+[.)]|[a-z][.)])\s+/;
const PAGE_NUMBER_RE = /^[-–—\s]*(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?[-–—\s]*$/i;
// Words a sentence doesn't end on.
const GOES_ON_RE = /(?:,|[-–—(/&]|\b(?:and|or|but|nor|the|a|an|of|to|in|on|at|for|with|by|from|as|that|which|who|whose|is|are|was|were|be|than|into|its|their|our|your|his|her|this|these|those|such|not))$/i;

const plain = (s) => s.replace(ANCHOR_RE, "").trim();

/** A block's kind: "paragraph", "list", or "other" (heading, table, quote, code, picture, rule…). */
function kindOf(block) {
	const t = plain(block);
	if (!t) return "empty";
	if (/^(?:#{1,6}\s|\||>|```|~~~|!\[|<(?!span)|(?:-{3,}|\*{3,}|_{3,})$|\$\$)/.test(t)) return "other";
	// A block that ends a fence or a table doesn't go on, whatever it starts with.
	if (/(?:```|~~~|\|)$/.test(t)) return "other";
	if (LIST_RE.test(t)) return "list";
	return "paragraph";
}

/** The text with closing marks (emphasis, quotes, brackets) taken off its end. */
const bareEnd = (s) => s.replace(/[\s*_)\]"'”’»`]+$/, "");
/** The text with opening marks taken off its start. */
const bareStart = (s) => s.replace(/^[\s*_("'“‘«`]+/, "");

const ended = (s) => /[.!?…:;]$/.test(bareEnd(s));
const startsLower = (s) => /^\p{Ll}/u.test(bareStart(plain(s)));
const brokenWord = (s) => /\p{L}-$/u.test(bareEnd(s));

/** A list's items: each its marker line and the lines under it, as one text. */
function itemsOf(block) {
	const items = [];
	for (const line of block.split("\n")) {
		if (LIST_RE.test(line) || !items.length) items.push(line.trim());
		else items[items.length - 1] += ` ${line.trim()}`;
	}
	return items.map((i) => plain(i.replace(LIST_RE, "")));
}

/** Does this list's last item look cut off? */
function itemCut(block) {
	const items = itemsOf(block);
	const last = items[items.length - 1] || "";
	if (GOES_ON_RE.test(bareEnd(last)) || brokenWord(last)) return true;
	// The list's own way: its other items end with a full stop, this one doesn't.
	const others = items.slice(0, -1);
	return others.length >= 1 && others.filter(ended).length / others.length >= 0.75 && !ended(last);
}

/** Should `next` (the top of a page) go on `prev` (the foot of the page before)? */
function goesOn(prev, next) {
	const pk = kindOf(prev);
	const nk = kindOf(next);
	if (nk !== "paragraph" || (pk !== "paragraph" && pk !== "list")) return false;
	const end = plain(prev);
	if (startsLower(next)) return true;
	if (pk === "list") return itemCut(prev);
	// A short line with no stop is more likely a label or a caption than half a sentence.
	return !ended(end) && (end.length > 40 || GOES_ON_RE.test(bareEnd(end)));
}

/** Joins `next` onto the end of `prev`, as one line (a line break would show as one). */
function join(prev, next) {
	const head = plain(next).replace(/\s*\n\s*/g, " ");
	const tail = prev.replace(/\s+$/, "");
	// "impor-" + "tant": one word again.
	if (brokenWord(tail) && startsLower(head)) {
		const m = /^([\s\S]*\p{L})-([\s*_)\]"'”’»`]*)$/u.exec(tail);
		if (m && !m[2]) return `${m[1]}${head}`;
	}
	return `${tail} ${head}`;
}

const blocksOf = (md) => md.split(/\n[ \t]*\n+/).filter((b) => b.trim());

/**
 * The pages [{ page, markdown }] with text cut by a page break made whole:
 * its rest moved up to the page it started on. A page left with no words by
 * that is marked `joined`, so it isn't shown as a page with nothing on it.
 * The pages given aren't changed.
 */
export function joinBrokenPages(pages) {
	const out = pages.map((p) => ({ ...p, markdown: p.markdown || "" }));
	// The page whose foot the next page's top might go on.
	let last = -1;
	for (let i = 0; i < out.length; i++) {
		const blocks = blocksOf(out[i].markdown);
		if (last >= 0 && blocks.length) {
			const before = blocksOf(out[last].markdown);
			// A page number at the foot, or at the head, is set aside to look past it.
			let footNumber = 0;
			while (before.length - footNumber > 1 && PAGE_NUMBER_RE.test(plain(before[before.length - 1 - footNumber]))) footNumber++;
			let headNumber = 0;
			while (blocks.length - headNumber > 1 && PAGE_NUMBER_RE.test(plain(blocks[headNumber]))) headNumber++;
			const prev = before[before.length - 1 - footNumber];
			const next = blocks[headNumber];
			if (prev && next && goesOn(prev, next)) {
				before.splice(before.length - 1 - footNumber, footNumber + 1, join(prev, next));
				blocks.splice(0, headNumber + 1);
				out[last].markdown = before.join("\n\n");
				out[i].markdown = blocks.join("\n\n");
				if (!blocks.length) {
					out[i].joined = true;
					continue; // its words went up: the page after may go on the same text
				}
			}
		}
		if (blocks.length) last = i;
		else if (!out[i].joined) last = -1; // a blank page: what's after it starts afresh
	}
	return out;
}
