// Merging notes from Drive or an import with the ones on this device.
import { db } from "./db.js";
import { combineNotes } from "./note-combine.js";
import { rereadNotes } from "./note-refresh.js";
import { wins } from "./note-schema.js";
import { mergeBoxes } from "./shelf.js";
import { mergeIndexes } from "./indexes.js";
import { state } from "./state.js";
import { mergeUsage } from "./usage-share.js";
import { changedOnBoth } from "./sync-status.js";
import { keepWriting } from "./note-guard.js";
import { isChild, keepPlace } from "./child-cards.js";
import { log } from "./telemetry.js";
import { mergeTrash, sameTrash } from "./trash.js";
import { compareSyncedSettings } from "./synced-settings.js";
import { capMarks, isBigLoss, keepLoss, lossOf } from "./merge-guard.js";
import { trustedNow } from "./clock.js";
import { keptTombstone, sameTime } from "./sync-plan.js";

// Merge notes by id; the newer updatedAt wins (see wins()). Boxes come in
// the same way, before the notes.
export async function mergeNotes(incoming, onProgress, isCancelled = () => false, boxes = []) {
	await mergeBoxes(boxes, {});
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const toPut = [];
	incoming.forEach((n) => {
		const cur = byId.get(n.id);
		if (!cur || wins(n, cur)) {
			// What was written here and not in the imported copy stays (unless removed on purpose).
			// So does the card it sits on, when it was put there after this copy was made.
			const next = cur ? keepPlace(keepWriting(n, cur), cur) : n;
			byId.set(n.id, next);
			toPut.push(next);
		}
	});
	const CHUNK = 25;
	for (let i = 0; i < toPut.length; i += CHUNK) {
		if (isCancelled()) break;
		await db.putNotes(toPut.slice(i, i + CHUNK), { source: "import" });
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
//
// `confirmLoss(loss)`, when given, is asked before a merge takes many cards
// off this device for good (models/merge-guard.js). It resolves "delete" to
// go on, "keep" to keep them (and send them back to Drive), or "later" to stop
// this merge with nothing written (an error with code "LOSS_PAUSED").
// Room for honest clocks a little apart before a delete marker counts as ahead.
const MARK_ROOM_MS = 60 * 1000;

// One at a time: a sync's merge and a change off the live line both start from
// state.notes, and side by side the one that ends last would undo the other.
let turn = Promise.resolve();
export function mergeRemote(remote, options) {
	const run = turn.then(() => merge(remote, options));
	turn = run.catch(() => {}); // the caller hears of it; the next merge still runs
	return run;
}

async function merge(remote, { confirmLoss = null } = {}) {
	if (remote.usage) await mergeUsage(remote.usage);
	let deleted = { ...state.deleted };
	for (const [id, at] of Object.entries(remote.deleted)) {
		if (at > (deleted[id] || "")) deleted[id] = at;
	}
	// A marker from a clock running ahead (here or elsewhere) would beat every
	// later edit for good: none may be later than now by the server's clock.
	let localTrash = state.trash;
	let remoteTrash = remote.trash || [];
	const limit = trustedNow() + MARK_ROOM_MS;
	({ deleted, trash: localTrash } = capMarks({ deleted, trash: localTrash }, limit));
	remoteTrash = capMarks({ deleted: {}, trash: remoteTrash }, limit).trash;
	const isDead = (n) => !!deleted[n.id] && deleted[n.id] >= (n.updatedAt || "");

	let localNotes = state.notes;
	const keptByAnswer = new Set();
	if (confirmLoss) {
		const loss = lossOf({ notes: state.notes, trash: localTrash, deleted, remoteNotes: remote.notes, remoteTrash });
		if (isBigLoss(loss)) {
			const answer = await confirmLoss(loss);
			log("Data guard", `A sync would take ${loss.cards.length + loss.trash.length} cards off this device; the answer was "${answer}"`, { level: "warn" });
			if (answer === "keep") {
				({ notes: localNotes, trash: localTrash, deleted } = keepLoss({ notes: state.notes, trash: localTrash, deleted }, loss));
				loss.cards.forEach((id) => keptByAnswer.add(id));
			} else if (answer !== "delete") {
				const error = new Error("Waiting for your answer before cards are removed from this device");
				error.code = "LOSS_PAUSED";
				throw error;
			}
		}
	}

	const baseById = new Map(state.notes.map((n) => [n.id, n]));
	const localById = new Map(localNotes.map((n) => [n.id, n]));
	const byId = new Map(localById);
	const remoteById = new Map(remote.notes.map((n) => [n.id, n]));
	// Why a card on Drive may not show up here: it was deleted, here or on another device.
	const gone = remote.notes.filter(isDead).length;
	if (gone) log("Data guard", `${gone} card${gone === 1 ? "" : "s"} on Google Drive stay${gone === 1 ? "s" : ""} away because ${gone === 1 ? "it was" : "they were"} deleted on one of your devices`, { level: "warn" });
	const toPut = [];
	const toDelete = [];
	let kept = 0;
	remote.notes.forEach((n) => {
		if (isDead(n)) return;
		const cur = byId.get(n.id);
		// Changed on both sides since the last sync: keep what each one wrote.
		const next = cur && changedOnBoth(cur, n) ? combineNotes(cur, n) : !cur || wins(n, cur) ? n : cur;
		// Whichever copy won, writing only the other one has stays, unless it was removed on purpose.
		const written = cur ? keepWriting(next, next === cur ? n : cur) : next;
		if (written !== next) kept++;
		// A note stays on its card: the place set last wins, whichever copy won the rest.
		const safe = cur ? keepPlace(keepPlace(written, cur), n) : written;
		if (safe !== cur) {
			byId.set(n.id, safe);
			toPut.push(safe);
		}
	});
	if (kept) log("Data guard", `Sync kept writing on ${kept} card${kept === 1 ? "" : "s"} that the other copy was missing`, { level: "warn" });
	// Kept by the person's answer: written here with their fresh time.
	for (const id of keptByAnswer) if (byId.get(id) === localById.get(id)) toPut.push(byId.get(id));
	for (const n of byId.values()) {
		if (isDead(n)) {
			byId.delete(n.id);
			toDelete.push(n.id);
		}
	}

	// Drive keeps tombstones in one form (models/backup.js: parseBackup). One written here
	// another way, or one Drive can't hold, is not Drive being behind.
	let remoteStale = Object.keys(deleted).some((id) => keptTombstone(id, deleted[id]) && !sameTime(deleted[id], remote.deleted[id]));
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

 const trash = mergeTrash(localTrash, remoteTrash, deleted, new Set(byId.keys()));
 const trashChanged = !sameTrash(trash, state.trash);
 // Against Drive's own copy: a time pulled back here is a change to send up.
 if (!sameTrash(trash, remote.trash || [])) remoteStale = true;
 const deletedChanged = !sameTombstones(deleted, state.deleted);
 // Nothing came in (most syncs): nothing is written and the cards aren't read back,
 // so state.notes keeps its identity and every cache keyed on it stays warm.
 if (toPut.length || toDelete.length || deletedChanged || trashChanged) {
  const settings = [...(deletedChanged ? [["deleted", deleted, null, state.deleted]] : []), ...(trashChanged ? [["trash", trash, null, state.trash]] : [])];
  await db.commit({ put: toPut.map((note) => ({ note, base: baseById.get(note.id), respectDeleted: true })), remove: toDelete.map((id) => ({ id, deletedAt: deleted[id] })), settings }, { source: "sync" });
  if (toPut.length || toDelete.length) await rereadNotes([...toPut.map((n) => n.id), ...toDelete]);
  if (deletedChanged) state.deleted = await db.getSetting("deleted", {});
  if (trashChanged) state.trash = await db.getSetting("trash", []);
 }
	const shelf = await mergeBoxes(remote.boxes, deleted);
	if (shelf.stale) remoteStale = true;
	const indexes = await mergeIndexes(remote.indexes || [], deleted);
	if (indexes.stale) remoteStale = true;
	// Settings that sync: the newer change of each wins (models/synced-settings.js).
	const settings = await mergeSettings(remote.settings || {});
	if (settings.stale) remoteStale = true;
	return { changed: toPut.length + toDelete.length + shelf.changed + indexes.changed + (trashChanged ? 1 : 0), settingsChanged: settings.keys.length, settingsKeys: settings.keys, remoteStale };
}

/**
 * What came down before a pull failed (services/drive-sync.js: pullVolumes):
 * the cards this device doesn't have are added, so a cleared device fills up
 * try by try and the next one only fetches the rest. It only adds: a card that is here,
 * the Trash, delete markers, Indexes and settings wait for a whole pull.
 * A note whose card hasn't come is held back too: alone it would show as a card of
 * its own, and it is that card that says whether it is private.
 * Resolves { added, held }.
 */
export async function takePart({ notes = [], deleted = {} }) {
	const here = new Set([...state.notes.map((n) => n.id), ...state.trash.map((e) => e.note.id)]);
	const dead = (n) => [deleted[n.id], state.deleted[n.id]].some((at) => at && at >= (n.updatedAt || ""));
	const wanted = notes.filter((n) => !here.has(n.id) && !dead(n));
	const cards = new Set([...state.notes, ...wanted].map((n) => n.id));
	const fresh = wanted.filter((n) => !isChild(n) || cards.has(n.parentId));
	const held = wanted.length - fresh.length;
	if (!fresh.length) return { added: 0, held };
	await db.commit({ put: fresh.map((note) => ({ note, respectDeleted: true })) }, { source: "sync" });
	await rereadNotes(fresh.map((n) => n.id));
	return { added: fresh.length, held };
}

/** The same tombstones, the same times. */
function sameTombstones(a, b) {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((id) => a[id] === b[id]);
}

/**
 * Takes each synced setting Drive changed later than this device, keeping
 * Drive's time, and tells the app (controllers/settings-sync.js puts them
 * to use). Resolves { keys, stale }: what came in, and whether Drive needs this device's.
 */
async function mergeSettings(remoteSettings) {
	const { take, stale } = compareSyncedSettings(remoteSettings);
	for (const [key, value, at] of take) await db.setSetting(key, value, { at });
	const keys = take.map(([key]) => key);
	if (keys.length) {
		log("Synchronizer", `Settings from another device: ${keys.join(", ")}`, { level: "routine" });
	}
	return { keys, stale };
}
