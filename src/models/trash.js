// The trash: a deleted card waits here for TRASH_DAYS before it is gone for
// good, like the Recycle Bin on a computer. Type "trash" in the search to open it.
//
// A card in the trash is out of state.notes, with a tombstone in state.deleted
// (as before), so every other device removes it from its thread too. The trash
// itself goes up in the backup, so the card can be brought back on any device:
//   - Restore puts the note back with a newer updatedAt, which wins over the tombstone.
//   - Delete forever writes a newer tombstone, which drops the trash entry everywhere.
// So an entry stays only while its tombstone is the one it was trashed with.
import { trustedISO } from "./clock.js";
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
		if (!e || typeof e.trashedAt !== "string" || !Number.isFinite(Date.parse(e.trashedAt)) || !e.note || typeof e.note.id !== "string") continue;
		const [note] = check ? normalizeNotes([e.note]) : [e.note];
		if (note) out.push({ trashedAt: new Date(e.trashedAt).toISOString(), note });
	}
	return out.sort((a, b) => (a.trashedAt < b.trashedAt ? 1 : -1));
}

/** Days left before a trashed card is deleted for good (0 = today). */
export function daysLeft(entry, now = Date.now()) {
	return Math.max(0, Math.ceil((Date.parse(entry.trashedAt) + TRASH_DAYS * DAY - now) / DAY));
}

/** Moves notes from the thread into the trash. */
export async function moveToTrash(notes) {
 // By the server's clock: a device running ahead would make a delete no edit can beat.
 const now = trustedISO();
 const ids = new Set(notes.map((n) => n.id));
 const deleted = { ...state.deleted, ...Object.fromEntries([...ids].map((id) => [id, now])) };
 const trash = [...notes.map((note) => ({ trashedAt: now, note })), ...state.trash.filter((e) => !ids.has(e.note.id))];
 await db.commit({ remove: [...ids].map((id) => ({ id, trashedAt: now })), settings: [["deleted", deleted, null, state.deleted], ["trash", trash, null, state.trash]], precondition: ({ notes: current }) => {
  for (const id of ids) if (!current.get(id)) throw new Error("A card was already deleted in another tab. Refresh and try again.");
 } }, { source: "trash" });
 state.notes = await db.allNotes(); state.deleted = await db.getSetting("deleted", {}); state.trash = await db.getSetting("trash", []);
}

/** Restore the note and remove its tombstone in the same durable commit. */
export async function restoreFromTrash(ids) {
 ids = new Set(ids);
 const now = new Date().toISOString();
 const back = state.trash.filter((e) => ids.has(e.note.id)).map((e) => ({ ...e.note, updatedAt: now }));
 if (!back.length) return 0;
 const deleted = { ...state.deleted }; back.forEach((n) => delete deleted[n.id]);
 const trash = state.trash.filter((e) => !ids.has(e.note.id));
 const expected = new Map(state.trash.filter((e) => ids.has(e.note.id)).map((e) => [e.note.id, e.trashedAt]));
 await db.commit({ put: back, settings: [["deleted", deleted, null, state.deleted], ["trash", trash, null, state.trash]], precondition: ({ notes, settings }) => {
  const current = new Map((settings.get("trash") || []).map((e) => [e.note.id, e.trashedAt]));
  for (const [id, at] of expected) if (notes.get(id) || current.get(id) !== at || settings.get("deleted")?.[id] !== at) throw new Error("The Trash changed in another tab. Reopen it and try again.");
 } }, { source: "restore" });
 state.notes = [...back, ...state.notes.filter((n) => !ids.has(n.id))].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
 state.notes = await db.allNotes(); state.deleted = await db.getSetting("deleted", {}); state.trash = await db.getSetting("trash", []); return back.length;
}

export async function deleteForever(ids) {
 ids = new Set(ids);
 const gone = state.trash.filter((e) => ids.has(e.note.id));
 if (!gone.length) return 0;
 const now = trustedISO();
 const trash = state.trash.filter((e) => !ids.has(e.note.id));
 const deleted = { ...state.deleted, ...Object.fromEntries(gone.map((e) => [e.note.id, now])) };
 await db.commit({ settings: [["deleted", deleted, null, state.deleted], ["trash", trash, null, state.trash]], precondition: ({ settings }) => {
  const current = new Map((settings.get("trash") || []).map((e) => [e.note.id, e.trashedAt]));
  for (const entry of gone) if (current.get(entry.note.id) !== entry.trashedAt || settings.get("deleted")?.[entry.note.id] !== entry.trashedAt) throw new Error("The Trash changed in another tab. Reopen it and try again.");
 } }, { source: "delete forever" });
 state.deleted = await db.getSetting("deleted", {}); state.trash = await db.getSetting("trash", []); return gone.length;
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
