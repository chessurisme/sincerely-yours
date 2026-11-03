// The trash: a deleted card waits here for TRASH_DAYS before it is gone for
// good, like the Recycle Bin on a computer. Type "trash" in the search to open it.
//
// A card in the trash is out of state.notes, with a tombstone in state.deleted
// (as before), so every other device removes it from its thread too. The trash
// itself goes up in the backup, so the card can be brought back on any device:
//   - Restore puts the note back with a newer updatedAt, which wins over the tombstone.
//   - Delete forever writes a newer tombstone, which drops the trash entry everywhere.
// So an entry stays only while its tombstone is the one it was trashed with.
import { db } from "./db.js";
import { normalizeNotes } from "./note-schema.js";
import { state } from "./state.js";

export const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

/** Trash entries: { trashedAt, note }. Bad ones are left out; `check` runs a backup's notes through the note checks. */
export function normalizeTrash(list, { check = true } = {}) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const e of list) {
		if (!e || typeof e.trashedAt !== "string" || !e.note || typeof e.note.id !== "string") continue;
		const [note] = check ? normalizeNotes([e.note]) : [e.note];
		if (note) out.push({ trashedAt: e.trashedAt, note });
	}
	return out.sort((a, b) => (a.trashedAt < b.trashedAt ? 1 : -1));
}

/** Days left before a trashed card is deleted for good (0 = today). */
export function daysLeft(entry, now = Date.now()) {
	return Math.max(0, Math.ceil((Date.parse(entry.trashedAt) + TRASH_DAYS * DAY - now) / DAY));
}

const save = () => db.setSetting("trash", state.trash);

/** Moves notes from the thread into the trash. */
export async function moveToTrash(notes) {
	const now = new Date().toISOString();
	const ids = new Set(notes.map((n) => n.id));
	for (const id of ids) await db.deleteNote(id);
	state.notes = state.notes.filter((n) => !ids.has(n.id));
	state.deleted = { ...state.deleted, ...Object.fromEntries([...ids].map((id) => [id, now])) };
	state.trash = [...notes.map((note) => ({ trashedAt: now, note })), ...state.trash.filter((e) => !ids.has(e.note.id))];
	await db.setSetting("deleted", state.deleted);
	await save();
}

/** Brings notes back from the trash; returns how many came back. */
export async function restoreFromTrash(ids) {
	ids = new Set(ids);
	const now = new Date().toISOString();
	const back = state.trash.filter((e) => ids.has(e.note.id)).map((e) => ({ ...e.note, updatedAt: now }));
	if (!back.length) return 0;
	await db.putNotes(back);
	state.notes = [...back, ...state.notes.filter((n) => !ids.has(n.id))].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	state.deleted = { ...state.deleted };
	back.forEach((n) => delete state.deleted[n.id]);
	state.trash = state.trash.filter((e) => !ids.has(e.note.id));
	await db.setSetting("deleted", state.deleted);
	await save();
	return back.length;
}

/** Deletes notes in the trash for good. */
export async function deleteForever(ids) {
	ids = new Set(ids);
	if (!ids.size) return 0;
	const now = new Date().toISOString();
	const gone = state.trash.filter((e) => ids.has(e.note.id));
	state.trash = state.trash.filter((e) => !ids.has(e.note.id));
	state.deleted = { ...state.deleted, ...Object.fromEntries(gone.map((e) => [e.note.id, now])) };
	await db.setSetting("deleted", state.deleted);
	await save();
	return gone.length;
}

/** Cards older than TRASH_DAYS leave for good; returns how many. */
export async function emptyExpired(now = Date.now()) {
	const old = state.trash.filter((e) => daysLeft(e, now) === 0).map((e) => e.note.id);
	return old.length ? deleteForever(old) : 0;
}

/**
 * Joins this device's trash with Drive's, after the tombstones are merged.
 * `alive` holds the ids now on the thread. Returns the joined list.
 */
export function mergeTrash(local, remote, deleted, alive) {
	const byId = new Map();
	for (const e of [...local, ...remote]) {
		const cur = byId.get(e.note.id);
		if (!cur || e.trashedAt > cur.trashedAt) byId.set(e.note.id, e);
	}
	return [...byId.values()].filter((e) => !alive.has(e.note.id) && deleted[e.note.id] === e.trashedAt).sort((a, b) => (a.trashedAt < b.trashedAt ? 1 : -1));
}

/** Whether two trash lists hold the same entries. */
export function sameTrash(a, b) {
	if (a.length !== b.length) return false;
	const key = (l) => l.map((e) => `${e.note.id}@${e.trashedAt}`).sort().join(",");
	return key(a) === key(b);
}
