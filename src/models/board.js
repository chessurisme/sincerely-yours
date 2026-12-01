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

/**
 * When a pin moved by hand was pinned, so it sorts between its new neighbors:
 * `newer` above it and `older` below (their pinnedAt, or null at an end). The
 * top takes now, or just past the newest; the bottom a second before the oldest.
 */
export function pinTimeBetween(newer, older, now = Date.now()) {
	const a = newer ? Date.parse(newer) : NaN;
	const b = older ? Date.parse(older) : NaN;
	let t;
	if (Number.isNaN(a) && Number.isNaN(b)) t = now;
	else if (Number.isNaN(a)) t = Math.max(now, b + 1);
	else if (Number.isNaN(b)) t = a - 1000;
	else t = a - b >= 2 ? Math.floor((a + b) / 2) : a - 1;
	return new Date(t).toISOString();
}

/**
 * Where a pin dropped at `to` goes in `times` (the other pins' pinnedAt, newest
 * first): its own time, and the pins under it that must step down a millisecond
 * each to stay below it. Halving the gap runs out after about ten drops into
 * the same place, and two pins with one time could swap; so the ones in the way
 * move, and only as far as they must.
 */
export function pinPlaces(times, to, now = Date.now()) {
	const when = pinTimeBetween(times[to - 1] || null, times[to] || null, now);
	const moved = [];
	let above = Date.parse(when);
	for (let i = to; i < times.length; i++) {
		const t = Date.parse(times[i]);
		if (Number.isNaN(t) || t < above) break;
		above -= 1;
		moved.push({ index: i, pinnedAt: new Date(above).toISOString() });
	}
	return { when, moved };
}

/** Gives a pinned card a new pin time (pinTimeBetween), which moves it on the board. */
export async function setPinTime(id, pinnedAt) {
	const cur = state.notes.find((n) => n.id === id);
	if (!cur || !cur.pinnedAt) return;
	const updated = { ...cur, pinnedAt, updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((n) => (n.id === id ? updated : n));
	await db.putNote(updated);
}
