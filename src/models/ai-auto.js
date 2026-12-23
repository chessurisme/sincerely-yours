// What may go to the AI without a tap, by what a card holds (no DOM, tested):
//   - a link card, a post or a picture card: all it is missing;
//   - a written note with a picture in it: only the words read in the
//     picture. The writing itself waits for Send to AI;
//   - a note of only words: nothing;
//   - a card locked from the AI, or a private one: nothing.
import { isPrivate } from "./private-cards.js";
import { pictureSources, plainWords } from "./space.js";

/** A card that is only its pictures: kept, pasted or linked, with no writing beside them (a title may be there). */
export function isPictureCard(n) {
	return !!n && !n.article && !n.canvas && !plainWords(n.body) && pictureSources(n).length > 0;
}

/** Of the `missing` parts (services/fill-card.js: missingParts), the ones that may be asked for unasked. */
export function autoParts(n, missing) {
	if (!n || n.aiLocked || isPrivate(n)) return [];
	if (n.article) return missing;
	// Feelings are found from a card's words, a title the person typed too: the look at the picture brings them instead.
	if (isPictureCard(n)) return missing.filter((p) => p === "look" || p === "title" || p === "words");
	return missing.filter((p) => p === "words");
}

// A card the AI couldn't answer for is asked again later, this many times at most.
export const AUTO_TRIES = 3;
export const AUTO_DAYS = 7;

/** Whether a card is new enough, and not tried too often, to be sent again on its own. */
export function mayTryAgain(n, tries, now = Date.now()) {
	return (tries || 0) < AUTO_TRIES && Date.parse(n.createdAt || "") >= now - AUTO_DAYS * 86400000;
}
