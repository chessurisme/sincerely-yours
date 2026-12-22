// "Saved the same day": what else was kept on the day a card was. A memory
// comes back more easily with the things that were around it.
import { shownCards } from "./private-cards.js";

/**
 * The other cards of the card's day, nearest in time first, without its own
 * notes, the card it sits on, or private cards.
 */
export function sameDayCards(notes, note) {
	if (!note.dayKey) return [];
	const at = Date.parse(note.createdAt);
	const far = (n) => Math.abs(Date.parse(n.createdAt) - at);
	return shownCards(notes)
		.filter((n) => n.dayKey === note.dayKey && n.id !== note.id && n.id !== note.parentId)
		.sort((a, b) => far(a) - far(b));
}
