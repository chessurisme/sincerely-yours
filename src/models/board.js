// The pinned cards: on Home (views/pins.js) and in the side panel, up to a
// hundred, the newest pin first. A card keeps when it was pinned (note.pinnedAt), so the
// board syncs and backs up with the notes.
import { db } from "./db.js";
import { state } from "./state.js";

export const BOARD_SIZE = 100;

/** The pinned cards, newest pin first. */
export function boardNotes() {
	return state.notes.filter((n) => n.pinnedAt).sort((a, b) => (a.pinnedAt < b.pinnedAt ? 1 : -1));
}

/**
 * Pins the card to the board, or takes it off. Returns "pinned", "unpinned",
 * or "full" when the board already holds BOARD_SIZE.
 */
export async function togglePin(note) {
	const cur = state.notes.find((n) => n.id === note.id) || note;
	if (!cur.pinnedAt && boardNotes().length >= BOARD_SIZE) return "full";
	const now = new Date().toISOString();
	const { pinnedAt, ...rest } = cur;
	const updated = pinnedAt ? { ...rest, updatedAt: now } : { ...rest, pinnedAt: now, updatedAt: now };
	state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
	await db.putNote(updated);
	return pinnedAt ? "unpinned" : "pinned";
}
