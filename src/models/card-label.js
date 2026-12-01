// What a screen reader says for a card among the cards: one name for the
// whole card (views/cards/card.js), so it reads as one card, not as each of
// its checkboxes and links. Opened in the reader, those are read one by one.
// Kinds with a name of their own (a song, an article, a canvas) keep theirs;
// these are the notes, checklists and pictures, which had none.

const MAX_NAME = 80;
const TASK_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/;

/** How many of a note's checkboxes are ticked: { done, total }. Code blocks are skipped. */
export function checklistCount(body) {
	let done = 0;
	let total = 0;
	let inCode = false;
	for (const line of String(body || "").split("\n")) {
		if (/^\s*(?:```|~~~)/.test(line)) inCode = !inCode;
		if (inCode) continue;
		// A quote or callout holds checkboxes too ("> - [ ] milk").
		const m = TASK_RE.exec(line.replace(/^(?:\s*>)+/, ""));
		if (!m) continue;
		total++;
		if (m[1] !== " ") done++;
	}
	return { done, total };
}

/** A short name: the title, or the first line of words, cut at a word. */
function shortName(title, text) {
	// Its last stop or colon is dropped: a comma follows it.
	const name = (String(title || "").trim() || String(text || "").split("\n").map((l) => l.trim()).find(Boolean) || "").replace(/[.!?:;,]+$/, "");
	if (name.length <= MAX_NAME) return name;
	const cut = name.slice(0, MAX_NAME);
	return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : MAX_NAME)}…`;
}

/**
 * A card's name for screen readers: "Groceries, a checklist, 2 of 5 done",
 * "Morning pages, a note", "Lisbon, 4 pictures". `text` is its words as
 * plain text; `pictures` how many pictures it is, when it's only pictures.
 */
export function cardLabel({ title = "", body = "", text = "", pictures = 0, quote = false, done = false } = {}) {
	const { done: ticked, total } = checklistCount(body);
	const what = pictures > 1 ? `${pictures} pictures` : pictures === 1 ? "a picture" : quote ? "a quote" : total ? `a checklist, ${ticked} of ${total} done` : "a note";
	const name = shortName(title, pictures ? "" : text);
	const label = name ? `${name}, ${what}` : what[0].toUpperCase() + what.slice(1);
	return done ? `${label}, done` : label;
}
