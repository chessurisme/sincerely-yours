// Private cards, like mymind's: a card tagged nsfw, private or hidden stays
// out of the cards, the side panel, the pins and the search, so nobody sees it
// over your shoulder. It shows again when the search asks for it: one of
// those words, its tag ("#private"), or "is:private". Taking the tag off
// brings the card back.

export const PRIVATE_TAGS = ["private", "nsfw", "hidden"];

/** Whether a card is kept out of sight (it has one of the private tags). */
export function isPrivate(n) {
	const tags = n && n.tags;
	return !!tags && tags.some((t) => PRIVATE_TAGS.includes(String(t).toLowerCase()));
}

/**
 * Whether a search read by parseQuery asks to see private cards: "is:private",
 * one of the tags ("#nsfw"), or the word itself ("private").
 */
export function asksForPrivate(query) {
	if (!query) return false;
	const named = (w) => PRIVATE_TAGS.includes(String(w).toLowerCase());
	return (query.is || []).includes("private") || (query.tags || []).some(named) || (query.words || []).some(named);
}

// The last list without its private cards, by the list's identity.
let cache = { from: null, out: null };

/** `notes` without the private ones (the same list when there are none). */
export function withoutPrivate(notes) {
	if (cache.from === notes) return cache.out;
	const out = notes.some(isPrivate) ? notes.filter((n) => !isPrivate(n)) : notes;
	cache = { from: notes, out };
	return out;
}
