// Private cards, like mymind's: a card tagged nsfw, private or hidden stays
// out of the cards, the side panel, the pins and the search, so nobody sees it
// over your shoulder. It shows again when the search asks for it: one of
// those words, its tag ("#private"), or "is:private". Taking the tag off
// brings the card back.

import { cardsById, withoutChildren } from "./child-cards.js";

export const PRIVATE_TAGS = ["private", "nsfw", "hidden"];

// Where a note's card is looked up: the app's cards (set in models/state.js),
// or the API's (api/_api-core.js). A note is private when its card is.
let cardsNow = () => null;
export function readCardsFrom(fn) {
	cardsNow = fn;
}

/** Whether a card carries one of the private tags itself. */
export function hasPrivateTag(n) {
	const tags = n && n.tags;
	return !!tags && tags.some((t) => PRIVATE_TAGS.includes(String(t).toLowerCase()));
}

/** Whether a card is kept out of sight: it has one of the private tags, or it is a note on a card that has. */
export function isPrivate(n) {
	if (hasPrivateTag(n)) return true;
	if (!n || typeof n.parentId !== "string" || !n.parentId) return false;
	const notes = cardsNow();
	return !!notes && hasPrivateTag(cardsById(notes).get(n.parentId));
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

/** The cards that show among the cards: not private, and not a note sitting on a card (models/child-cards.js). */
export function shownCards(notes) {
	return withoutPrivate(withoutChildren(notes));
}

/**
 * The tags without the private ones. The AI's tags go through this: those
 * three words are the person's own say, and an AI that wrote one would hide
 * a card nobody asked to hide.
 */
export function withoutPrivateTags(tags) {
	return (tags || []).filter((t) => !PRIVATE_TAGS.includes(String(t).toLowerCase()));
}

/** The words the AI is told about, so it never writes those tags itself. */
export const PRIVATE_TAGS_NOTE = `The tags ${PRIVATE_TAGS.join(", ")} are reserved: a card with one of them is kept out of sight until the person searches for it. Never use them as a tag.`;
