// Which notes match the search.
import { dayLabel } from "../utils/dates.js";
import { typeNamed } from "./card-types.js";
import { shortId } from "./note-links.js";
import { cardType, DATA_IMAGE_RE } from "./note.js";
import { allNotesText } from "./annotation-pages.js";

/**
 * The search, read once. "type:audio" asks for a kind of card
 * ("type:document" for PDFs, see typeNamed); "#word" asks for a tag, and a
 * tag with spaces is searched with dashes ("#rainy-days"). Every other word
 * is looked for on its own in the text, tags and summary, so "pie apple"
 * finds "apple pie". A "type:" still being typed ("type:aud") asks for
 * nothing yet; nor does a lone "#".
 */
export function parseQuery(q) {
	const types = [];
	const tags = [];
	const words = [];
	for (const word of q.toLowerCase().split(/\s+/)) {
		if (!word || word === "#") continue;
		if (word.startsWith("type:")) {
			const type = typeNamed(word.slice(5));
			if (type) types.push(type);
		} else if (word.startsWith("#")) tags.push(word.slice(1));
		else words.push(word);
	}
	return { types, tags, words };
}

// What the search looks through in each note, made the first time the note
// is searched. A note changed is a new object, so what's kept here is always
// current for its note. Pictures kept in the text (data: links) are left out:
// they're long and nobody searches for them.
const records = new WeakMap();

function record(n) {
	let r = records.get(n);
	if (r) return r;
	const files = (n.attachments || []).map((a) => a.name).join("\n");
	const comments = (n.comments || []).map((c) => c.text || "").join("\n");
	const card = n.article ? `${n.article.title}\n${n.article.source}\n${n.article.summary || ""}` : "";
	const body = (n.body || "").replace(DATA_IMAGE_RE, " ");
	r = {
		text: `${shortId(n)}\n${n.title || ""}\n${body}\n${allNotesText(n)}\n${comments}\n${files}\n${dayLabel(n.dayKey)}\n${(n.tags || []).join("\n")}\n${card}`.toLowerCase(),
		tags: (n.tags || []).map((t) => t.replace(/\s+/g, "-").toLowerCase()),
		type: undefined, // worked out when a search first asks for a kind
	};
	records.set(n, r);
	return r;
}

/** Whether a note matches a search read by parseQuery. The quick checks go first. */
export function matches(n, { types, tags, words }) {
	const r = record(n);
	// A tag matches from its start, so "#gro" finds "groceries" while it's typed.
	for (const tag of tags) if (!r.tags.some((t) => t.startsWith(tag))) return false;
	if (types.length) {
		if (r.type === undefined) r.type = cardType(n);
		if (types.some((t) => t !== r.type)) return false;
	}
	for (const word of words) if (!r.text.includes(word)) return false;
	return true;
}

/**
 * Whether every note matching `next` also matches `prev`: the search only
 * grew, the way it does while a word is typed. Then the next search need only
 * look through what the last one found.
 */
function narrows(prev, next) {
	return (
		prev.types.every((t) => next.types.includes(t)) &&
		prev.tags.every((t) => next.tags.some((n) => n.startsWith(t))) &&
		prev.words.every((w) => next.words.some((n) => n.includes(w)))
	);
}

// The last search, to narrow from while typing goes on.
let last = null;

/** The notes that match `q`, as a new list in the same order. */
export function searchNotes(notes, q) {
	if (!q.trim()) {
		last = null;
		return notes.slice();
	}
	const query = parseQuery(q);
	// The same list of notes (a note added, changed or removed makes a new
	// list, or a longer one) and a search that only grew.
	const same = last && last.notes === notes && last.count === notes.length;
	const pool = same && narrows(last.query, query) ? last.found : notes;
	const found = pool.filter((n) => matches(n, query));
	last = { notes, count: notes.length, query, found: found.slice() };
	return found;
}
