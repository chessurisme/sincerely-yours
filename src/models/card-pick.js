// Finding a card in a list to pick from (Add cards, Add a card, Move to, Copy into).
import { shortId } from "./note-links.js";
import { shortName } from "./on-this-day.js";

/**
 * Whether a card fits the words typed: part of its name or a tag, or the
 * start of its ID, however it was copied ("46e3bfa2", "#46e3bfa2",
 * "[[46e3bfa2]]", or the full one with its dashes).
 */
export function pickMatches(note, typed) {
	const q = typed.trim().toLowerCase();
	if (!q) return true;
	if (shortName(note).toLowerCase().includes(q)) return true;
	const bare = q.replace(/^\[\[|\]\]$/g, "").replace(/^#/, "").trim();
	if (!bare) return false;
	if ((note.tags || []).some((t) => t.toLowerCase().includes(bare))) return true;
	const id = bare.replace(/-/g, "");
	return !!id && (shortId(note).startsWith(id) || note.id.replace(/[^a-z0-9]/gi, "").toLowerCase().startsWith(id));
}
