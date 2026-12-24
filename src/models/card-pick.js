// Finding a card in a list to pick from (Add cards, Add a card, Move to, Copy into).
import { shortId } from "./note-links.js";
import { shortName } from "./on-this-day.js";

// What was typed without a link's brackets or a tag's hash.
const bareOf = (typed) => typed.trim().toLowerCase().replace(/^\[\[|\]\]$/g, "").replace(/^#/, "").trim();

/** Whether what's typed is the start of a card's ID, however it was copied. */
export function idStarts(note, typed) {
	const id = bareOf(typed).replace(/-/g, "");
	return !!id && (shortId(note).startsWith(id) || note.id.replace(/[^a-z0-9]/gi, "").toLowerCase().startsWith(id));
}

/**
 * Whether a card fits the words typed: part of its name or a tag, or the
 * start of its ID, however it was copied ("46e3bfa2", "#46e3bfa2",
 * "[[46e3bfa2]]", or the full one with its dashes).
 */
export function pickMatches(note, typed) {
	const q = typed.trim().toLowerCase();
	if (!q) return true;
	if (shortName(note).toLowerCase().includes(q)) return true;
	const bare = bareOf(typed);
	if (!bare) return false;
	if ((note.tags || []).some((t) => t.toLowerCase().includes(bare))) return true;
	return idStarts(note, typed);
}
