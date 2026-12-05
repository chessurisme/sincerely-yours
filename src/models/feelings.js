// The feelings found for each card by api/feelings.js (FLAGGED: see
// FEELINGS_FOR_ALL), kept on this device beside the cards, never in them:
// writing them into a card would make it look edited, and could win over a
// real edit made on another device. A link card's own feelings, from its
// summary (article.emotions), come first.
//
// A kept entry: id -> { e: emotions, h: the fingerprint of the words they
// were found for (models/space.js feelingText), so a card is asked again
// once its words change }.
import { cleanEmotions } from "../config/emotions.js";

let found = new Map();
let version = 0;

/** Goes up whenever a card's feelings change, so what's worked out from them can be worked out again. */
export const feelingsVersion = () => version;

/** Every kept entry, as an object (for saving). */
export const feelingsData = () => Object.fromEntries(found);

/** Puts back what was saved (bad entries left out). */
export function loadFeelingsData(data) {
	found = new Map();
	for (const [id, v] of Object.entries(data && typeof data === "object" ? data : {})) {
		const e = cleanEmotions(v && v.e);
		if (e.length && typeof v.h === "string") found.set(id, { e, h: v.h });
	}
	version++;
}

export function setFeelings(id, emotions, hash) {
	const e = cleanEmotions(emotions);
	if (!e.length) return;
	found.set(id, { e, h: hash });
	version++;
}

/** Lets go of a card's kept feelings, so they are asked for again (Regenerate). */
export function forgetFeelings(id) {
	if (found.delete(id)) version++;
}

/** The fingerprint the card's kept feelings were found for ("" when none). */
export const feelingsHash = (id) => (found.get(id) || {}).h || "";

/** A card's top feelings: set by hand, else from its summary, else as found for it, else none. */
export function cardEmotions(n) {
	if (n && Array.isArray(n.feelings)) return n.feelings;
	const own = n && n.article && Array.isArray(n.article.emotions) ? n.article.emotions : [];
	if (own.length) return own;
	const kept = n && found.get(n.id);
	return kept ? kept.e : [];
}
