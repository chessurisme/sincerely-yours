// The weekly look back: what was saved in the last seven days and how it connects, worked
// out on the device. Shown for a day, then not again for a week. No DOM, tested.
import { dayKey } from "../utils/dates.js";
import { mayAsk } from "./orbit-words.js";
import { withoutPrivateTags } from "./private-cards.js";

export const WEEK_KEY = "orbitWeek"; // { at: when this one was first shown, skipped? }
const DAY_MS = 24 * 60 * 60 * 1000;
const OLDER_DAYS = 30; // saved this long ago is an older card

/** Whether the look back shows now. */
export function weekDue(kept, now = Date.now()) {
	const at = Date.parse(kept?.at);
	if (!Number.isFinite(at) || now - at >= 7 * DAY_MS) return true;
	return !kept.skipped && now - at < DAY_MS;
}

/** Whether a showing that starts now is a new one, to be written down. */
export const weekStarts = (kept, now = Date.now()) => !Number.isFinite(Date.parse(kept?.at)) || now - Date.parse(kept.at) >= 7 * DAY_MS;

/**
 * { cards (newest first), tag: { name, count } | null, pair: { card, older, e } | null }, or
 * null when nothing was saved. `pair` is one of this week's cards with the older one closest to
 * it; `near(note)` gives a card's closest ones as [{ note, e }], `e` being Same Space's entry.
 */
export function weekOf(notes, near, now = new Date()) {
	const first = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7)); // the same days as the search "on:7d"
	const cards = notes.filter((n) => mayAsk(n) && dayKey(new Date(n.createdAt)) >= first).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	if (!cards.length) return null;
	const counts = new Map();
	for (const n of cards) for (const t of new Set(withoutPrivateTags((n.tags || []).map((x) => x.toLowerCase())))) counts.set(t, (counts.get(t) || 0) + 1);
	const [name, count] = [...counts].sort((a, b) => b[1] - a[1])[0] || ["", 0];
	let pair = null;
	for (const card of cards)
		for (const { note, e } of near(card))
			if (mayAsk(note) && now - Date.parse(note.createdAt) >= OLDER_DAYS * DAY_MS && !(pair?.e.s >= e.s)) pair = { card, older: note, e };
	return { cards, tag: count >= 2 ? { name, count } : null, pair };
}
