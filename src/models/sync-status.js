// Which cards haven't reached Drive yet.
//
// Nothing at the save sites needs to know: a good sync records each note's
// updatedAt as it went up, and any note that no longer matches has changed
// since. An edit made while the upload runs has a newer time, so it stays
// unsynced until the next one.
import { db } from "./db.js";
import { state } from "./state.js";

/** What's about to go up, taken before the upload so later edits don't count. */
export const syncSnapshot = (notes) => notes.map((n) => [n.id, n.updatedAt]);

// Versions that came over the live line (controllers/live-sync.js), which this device has as
// the other one made them: a sync that began before they came must not forget that.
const live = new Map();

/** These versions are another device's, sent live: Drive's copy of them, when it comes, is no second change. */
export async function markLive(pairs) {
	if (!pairs.length) return;
	for (const [id, updatedAt] of pairs) live.set(id, updatedAt);
	state.synced = { ...(state.synced || {}), ...Object.fromEntries(pairs) };
	await db.setSetting("synced", state.synced);
}

/** On Drive as of the snapshot. `keepFiles`: some files didn't go up, so a note
 *  with attachments that was waiting keeps waiting. */
export async function recordSynced(snapshot, { keepFiles = false } = {}) {
	const prev = state.synced || {};
	const byId = keepFiles ? new Map(state.notes.map((n) => [n.id, n])) : null;
	const next = {};
	let moved = !state.synced || snapshot.length !== Object.keys(prev).length;
	for (const [id, updatedAt] of snapshot) {
		const n = byId && byId.get(id);
		next[id] = n && n.attachments && prev[id] !== updatedAt ? prev[id] : updatedAt;
		if (next[id] !== prev[id]) moved = true;
	}
	if (live.size) {
		const now = new Map(state.notes.map((n) => [n.id, n.updatedAt]));
		for (const [id, updatedAt] of live) {
			if (now.get(id) !== updatedAt || next[id] === updatedAt) live.delete(id);
			else {
				next[id] = updatedAt;
				moved = true;
			}
		}
	}
	if (!moved) return;
	state.synced = next;
	await db.setSetting("synced", next);
}

export function isUnsynced(n) {
	return !!state.synced && state.driveBackup && state.synced[n.id] !== n.updatedAt;
}

/** Whether the card shows its dashed edge. A normal save online syncs within a
 *  moment and shows nothing; this is for changes that are really stuck here. */
export const showsUnsynced = (n) => (state.syncStuck || state.needsSignIn) && isUnsynced(n);

/** Both sides changed this note since this device last synced it. */
export function changedOnBoth(local, remote) {
	if (!state.synced || local.updatedAt === remote.updatedAt) return false;
	const base = state.synced[local.id];
	return base !== undefined && base !== local.updatedAt && base !== remote.updatedAt;
}
