// A sync that would take many cards off this device stops and asks first.
// A delete made on one device reaches every other device, and a whole journal
// once went that way by mistake. Cards that land in the Trash here are not
// counted (they can still come back), nor are Trash entries whose time is up.
import { TRASH_DAYS } from "./trash.js";

const DAY = 24 * 60 * 60 * 1000;
/** At least this many cards lost is always asked about. */
export const LOSS_ASK_COUNT = 20;
/** Fewer than LOSS_ASK_COUNT is asked about when it is this share of all of them (and at least LOSS_ASK_MIN). */
export const LOSS_ASK_SHARE = 0.25;
export const LOSS_ASK_MIN = 5;

/**
 * What a merge would take off this device for good: { cards, trash, total }.
 * `cards` are live cards whose newest version loses to a delete marker and
 * that don't go to the Trash; `trash` are Trash entries deleted for good
 * elsewhere before their time was up.
 */
export function lossOf({ notes, trash, deleted, remoteNotes = [], remoteTrash = [], now = Date.now() }) {
	const remoteById = new Map(remoteNotes.map((n) => [n.id, n]));
	const dead = (n) => !!n && !!deleted[n.id] && deleted[n.id] >= (n.updatedAt || "");
	const trashed = new Set([...trash, ...remoteTrash].filter((e) => e && e.note && deleted[e.note.id] === e.trashedAt).map((e) => e.note.id));
	const cards = notes.filter((n) => dead(n) && (!remoteById.has(n.id) || dead(remoteById.get(n.id))) && !trashed.has(n.id)).map((n) => n.id);
	const live = new Set(remoteNotes.filter((n) => !dead(n)).map((n) => n.id));
	const gone = trash.filter((e) => deleted[e.note.id] && deleted[e.note.id] !== e.trashedAt && !live.has(e.note.id) && Date.parse(e.trashedAt) + TRASH_DAYS * DAY > now).map((e) => e.note.id);
	return { cards, trash: gone, total: notes.length + trash.length };
}

/** Whether a loss is big enough to ask about. */
export function isBigLoss({ cards, trash, total }) {
	const count = cards.length + trash.length;
	return count >= LOSS_ASK_COUNT || (count >= LOSS_ASK_MIN && count >= total * LOSS_ASK_SHARE);
}

/**
 * Keeping them: live cards get a fresh updatedAt and lose their delete marker,
 * Trash entries a fresh trashedAt (with the marker moved to match), so both are
 * newer than the delete from elsewhere and the next sync sends them back to it.
 * Resolves { notes, trash, deleted }, new objects throughout.
 */
export function keepLoss({ notes, trash, deleted }, loss, at = new Date().toISOString()) {
	const cards = new Set(loss.cards);
	const gone = new Set(loss.trash);
	// Later than every delete it answers, even one from a device whose clock runs ahead.
	const now = afterMarks(Object.fromEntries([...cards, ...gone].map((id) => [id, deleted[id]])), Date.parse(at));
	const marks = { ...deleted };
	for (const id of cards) delete marks[id];
	for (const id of gone) marks[id] = now;
	return {
		notes: notes.map((n) => (cards.has(n.id) ? { ...n, updatedAt: now } : n)),
		trash: trash.map((e) => (gone.has(e.note.id) ? { ...e, trashedAt: now } : e)),
		deleted: marks,
	};
}

/**
 * Delete markers no later than `limit` (ms; trustedNow and a little room): a
 * marker past it came from a clock running ahead, and would beat every later
 * edit for good, so it is pulled back to the limit. A Trash entry belongs to its
 * marker by having the same time (models/trash.js: mergeTrash), so it moves too.
 * Resolves { deleted, trash }: the same objects when nothing was past it.
 */
export function capMarks({ deleted, trash }, limit) {
	const cap = new Date(limit).toISOString();
	const late = Object.entries(deleted || {}).filter(([, at]) => at > cap);
	const lateTrash = (trash || []).some((e) => e.trashedAt > cap);
	if (!late.length && !lateTrash) return { deleted, trash };
	const next = { ...deleted };
	for (const [id] of late) next[id] = cap;
	return { deleted: next, trash: (trash || []).map((e) => (e.trashedAt > cap ? { ...e, trashedAt: cap } : e)) };
}

/**
 * A time later than now and than every delete marker given: what brought-back
 * cards are stamped with. A marker more than a day ahead is a broken clock,
 * not a delete to beat: following it would make these copies outrank every
 * edit made after them, so it is held to a day ahead.
 */
export function afterMarks(marks, now = Date.now()) {
	let latest = 0;
	for (const at of Object.values(marks || {})) latest = Math.max(latest, Date.parse(at) || 0);
	return new Date(Math.max(now, Math.min(latest + 1, now + DAY))).toISOString();
}
