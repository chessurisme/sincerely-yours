// Merging notes from Drive or an import with the ones on this device.
import { db } from "./db.js";
import { gcFiles } from "./file-cleanup.js";
import { combineNotes } from "./note-combine.js";
import { wins } from "./note-schema.js";
import { mergeBoxes } from "./shelf.js";
import { state } from "./state.js";
import { mergeUsage } from "./usage-share.js";
import { changedOnBoth } from "./sync-status.js";
import { mergeTrash, sameTrash } from "./trash.js";

// Merge notes by id; the newer updatedAt wins (see wins()). Boxes come in
// the same way, before the notes.
export async function mergeNotes(incoming, onProgress, isCancelled = () => false, boxes = []) {
	await mergeBoxes(boxes, {});
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const toPut = [];
	incoming.forEach((n) => {
		const cur = byId.get(n.id);
		if (!cur || wins(n, cur)) {
			byId.set(n.id, n);
			toPut.push(n);
		}
	});
	const CHUNK = 25;
	for (let i = 0; i < toPut.length; i += CHUNK) {
		if (isCancelled()) break;
		await db.putNotes(toPut.slice(i, i + CHUNK));
		onProgress && onProgress(Math.min(1, (i + CHUNK) / Math.max(1, toPut.length)));
		await new Promise((r) => setTimeout(r, 40)); // let the bar breathe
	}
	state.notes = await db.allNotes();
	// An explicit import brings notes back even if this device deleted them
	// earlier (boxes too); drop their tombstones so the next sync does not delete them again.
	const revived = [...toPut, ...state.boxes].filter((n) => state.deleted[n.id]);
	if (revived.length) {
		state.deleted = { ...state.deleted };
		revived.forEach((n) => delete state.deleted[n.id]);
		await db.setSetting("deleted", state.deleted);
	}
	return toPut.length;
}

// Two-way merge with the Drive copy, per note: the most recent change wins,
// whether that is an edit (updatedAt) or a delete (tombstone time).
// Returns how many notes changed here and whether Drive is missing anything
// this device has (so the caller knows to upload).
export async function mergeRemote(remote) {
	if (remote.usage) await mergeUsage(remote.usage);
	const deleted = { ...state.deleted };
	for (const [id, at] of Object.entries(remote.deleted)) {
		if (at > (deleted[id] || "")) deleted[id] = at;
	}
	const isDead = (n) => !!deleted[n.id] && deleted[n.id] >= (n.updatedAt || "");

	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const remoteById = new Map(remote.notes.map((n) => [n.id, n]));
	const toPut = [];
	const toDelete = [];
	remote.notes.forEach((n) => {
		if (isDead(n)) return;
		const cur = byId.get(n.id);
		// Changed on both sides since the last sync: keep what each one wrote.
		const next = cur && changedOnBoth(cur, n) ? combineNotes(cur, n) : !cur || wins(n, cur) ? n : cur;
		if (next !== cur) {
			byId.set(n.id, next);
			toPut.push(next);
		}
	});
	for (const n of byId.values()) {
		if (isDead(n)) {
			byId.delete(n.id);
			toDelete.push(n.id);
		}
	}

	let remoteStale = Object.keys(deleted).some((id) => deleted[id] !== remote.deleted[id]);
	if (!remoteStale) {
		for (const n of byId.values()) {
			const r = remoteById.get(n.id);
			// Drive is behind when it lacks a note, has an older copy, or has
			// one that lost its card details (wins() on a tie): upload to repair it.
			if (!r || wins(n, r)) {
				remoteStale = true;
				break;
			}
		}
	}

	// Update memory first, in one step, so a save that lands while IndexedDB
	// is still writing is not overwritten by this merge.
	state.notes = [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	state.deleted = deleted;
	// The trash, joined with Drive's: an entry stays while its own tombstone does.
	const remoteTrash = remote.trash || [];
	const trash = mergeTrash(state.trash, remoteTrash, deleted, new Set(byId.keys()));
	const trashChanged = !sameTrash(trash, state.trash);
	if (!sameTrash(trash, remoteTrash)) remoteStale = true;
	state.trash = trash;
	// The database is written before anything else awaits: a note saved while
	// this merge runs is written after it, so it isn't overwritten by the
	// merged copy. (Settings are written as they are now, not as merged.)
	if (toPut.length) await db.putNotes(toPut);
	for (const id of toDelete) await db.deleteNote(id);
	await db.setSetting("deleted", state.deleted);
	if (trashChanged) await db.setSetting("trash", state.trash);
	const shelf = await mergeBoxes(remote.boxes, deleted);
	if (shelf.stale) remoteStale = true;
	if (toPut.length || toDelete.length || trashChanged) await gcFiles();
	return { changed: toPut.length + toDelete.length + shelf.changed + (trashChanged ? 1 : 0), remoteStale };
}
