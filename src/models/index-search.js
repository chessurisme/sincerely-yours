// Searching inside one Index: its own cards, its sections' cards and the notes
// on those cards, never the rest. The words go by the rules of the Cards search
// (models/search.js); a kind and tags, picked from the ones this Index has,
// narrow it further. No DOM, so it is tested.
import { idStarts } from "./card-pick.js";
import { childrenOf } from "./child-cards.js";
import { wallEntries } from "./index-rules.js";
import { cardType } from "./note.js";
import { asksForPrivate, isPrivate } from "./private-cards.js";
import { notesMatching, parseQuery } from "./search.js";

/** How many tags are offered at once, most used first. */
export const TAGS_SHOWN = 12;

export const noFilter = () => ({ text: "", type: "", tags: [] });
export const isFiltering = (f) => !!(f.text.trim() || f.type || f.tags.length);

const kindOf = (n) => cardType(n) || "note";
/** A tag as the search writes it: "Road Trips" is "road-trips". */
export const tagKey = (t) => String(t).trim().replace(/\s+/g, "-").toLowerCase();
const hasTag = (n, key) => (n.tags || []).some((t) => tagKey(t) === key);

/**
 * Every card a search in `index` looks through, in the Index's own order, each
 * once: `{ note, owner, path }`. A note on a listed card follows its card; the
 * Index doesn't point to it itself, so it has no `owner`.
 */
export function cardsInside(index, notes, indexById, facts = null) {
	const noteById = new Map(notes.map((n) => [n.id, n]));
	const entries = wallEntries(index, noteById, indexById, facts);
	const seen = new Set(entries.map((e) => e.id));
	const out = [];
	for (const e of entries) {
		out.push({ note: noteById.get(e.id), owner: e.owner, path: e.path });
		for (const child of childrenOf(notes, e.id)) {
			if (seen.has(child.id)) continue;
			seen.add(child.id);
			out.push({ note: child, owner: null, path: "" });
		}
	}
	return out;
}

/** The cards among `inside` with the words typed. Private ones only when the words ask for them. */
function withWords(inside, text, notes) {
	if (!text.trim()) return inside.filter((e) => !isPrivate(e.note));
	const own = inside.map((e) => e.note);
	const query = parseQuery(text);
	const found = new Set(notesMatching(own, query, notes));
	const secret = asksForPrivate(query);
	// A card's ID finds it however it was copied: "#46e3bfa2", "[[46e3bfa2]]".
	for (const n of own) if (idStarts(n, text) && (secret || !isPrivate(n))) found.add(n);
	return inside.filter((e) => found.has(e.note));
}

const count = (keys) => {
	const by = new Map();
	for (const k of keys) by.set(k, (by.get(k) || 0) + 1);
	return by;
};
const mostFirst = (by) => [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

/**
 * What a search in an Index finds: `found`, the cards in order, and the kinds
 * and tags that would narrow it, each with how many cards it would leave, so
 * none leads to nothing. The ones picked always stay, to be taken off again.
 */
export function searchInside(inside, { text = "", type = "", tags = [] }, notes) {
	const worded = withWords(inside, text, notes);
	const tagged = worded.filter((e) => tags.every((t) => hasTag(e.note, t)));
	const found = type ? tagged.filter((e) => kindOf(e.note) === type) : tagged;
	const types = count(tagged.map((e) => kindOf(e.note)));
	if (type && !types.has(type)) types.set(type, 0);
	const tagCounts = count(found.flatMap((e) => [...new Set((e.note.tags || []).map(tagKey))]));
	const others = mostFirst(tagCounts).filter(([t]) => !tags.includes(t));
	return {
		found,
		types: mostFirst(types).map(([key, n]) => ({ key, n })),
		tags: [...tags.map((t) => [t, tagCounts.get(t) || 0]), ...others.slice(0, TAGS_SHOWN)].map(([key, n]) => ({ key, n })),
	};
}

/** The same search written for the Cards search box, to look through every card. */
export function asCardsQuery({ text = "", type = "", tags = [] }) {
	return [type && `type:${type}`, ...tags.map((t) => `#${t}`), text.trim()].filter(Boolean).join(" ");
}
