import { noted, report } from "../models/problems.js";
import { orphanPlan } from "../models/orphans.js";
import { fileDigest, volumeDigest } from "./volume-digest.js";
import { readVolume } from "./volume-read.js";
import { combineBackupCopies } from "../models/backup-copies.js";
// Talking to the Drive backup: the notes file and the attachments.
import * as att from "../models/attachments.js";
import * as attFiles from "./attachments.js";
import { normalizeKeep, parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import * as drive from "./google/drive.js";
import { LockedBackupError, openBackup, openFile, sealBackup, sealFile, sealStamp, fileVariant } from "./backup-crypto.js";
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { jsonBlob } from "../utils/json-blob.js";
import { wins } from "../models/note-schema.js";
import { assignVolumes, listMap, normalizeVolumeList, volumeBlob, volumeFile, volumeJson, volumeNumber, volumeRev } from "../models/volumes.js";
import { log } from "../models/telemetry.js";
import { incomingIds, sameTime } from "../models/sync-plan.js";
import { isBusy } from "./request.js";

// The backup is a small file of prerequisites (name, boxes, settings, the
// trash, what was deleted, and the list of volumes) plus the cards, fifty to
// a volume, each volume a file of its own (models/volumes.js). Drive's list
// of volumes as this device last saw it is kept ("volumeList"), so a sync
// knows which volumes it must send and which it can leave.
const LIST_KEY = "volumeList";
const VOLUMES_AT_ONCE = 4;
// A volume with more than this in it (photos) comes down with no other big one beside it: four at once
// can be more than a phone has room for.
const HEAVY_BYTES = 4 * 1024 * 1024;
let heavyTurn = Promise.resolve();
function oneHeavyAtATime(vol, fn) {
	if (!(vol.bytes > HEAVY_BYTES)) return fn();
	const run = heavyTurn.then(fn);
	heavyTurn = run.catch(() => {});
	return run;
}
// This many volumes given up on because Google is busy ends the pull.
const BUSY_VOLUMES = 3;
let knownList = null;
let expectedBackup;
let extraBackups = [];
let committedFileRefs = {};
// From the backup as last read or written: its `keep`, and its Trash (models/backup.js: normalizeKeep).
let committedKeep = {};
let committedTrash = [];
// What each volume file on Drive holds, as last read, matched or written here: fileId → its cards.
// A volume file is never rewritten, so one seen before is never downloaded again. Only the
// cards' own objects are kept (never mutated), and only for files the backup lists.
const seenVolumes = new Map();

/** Drive's list of volumes as this device last saw it: [{ n, ids, rev, bytes, seal }]. */
export async function knownVolumes() {
	if (!knownList) knownList = normalizeVolumeList(await db.getSetting(LIST_KEY, [])) || [];
	return knownList;
}

async function rememberVolumes(list) {
	knownList = list;
	const listed = new Set(list.map((v) => v.fileId));
	for (const id of seenVolumes.keys()) if (!listed.has(id)) seenVolumes.delete(id);
	await db.setSetting(LIST_KEY, list);
}

/**
 * The cards in Drive's volumes. A volume whose cards this device already
 * has, the very same versions, isn't fetched: its cards are read from here.
 *
 * One volume that can't be read doesn't stop the others from coming down. The
 * sync still fails (nothing may go up over cards this device never saw), and
 * its error carries what did come in: `part` = { notes, left }, `left` being
 * how many cards are still to come (models/merge.js: takePart).
 */
async function pullVolumes(list) {
	const packed = await db.packedIds();
	const known = new Set(packed.size ? (await knownVolumes()).map((v) => v.fileId).filter(Boolean) : []);
	let unpacked = false;
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const out = new Map();
	const take = (n) => {
		const cur = out.get(n.id);
		if (!cur || wins(n, cur)) out.set(n.id, n);
	};
	let files = null;
	let fetched = 0;
	let failure = null;
	let busy = 0;
	const unread = [];
	const readOne = async (vol) => {
		const mine = vol.ids.map((id) => byId.get(id));
		if (mine.every(Boolean) && (vol.digest ? await volumeDigest(mine) === vol.digest : vol.rev && volumeRev(mine) === vol.rev)) {
			mine.forEach(take);
			if (vol.fileId) seenVolumes.set(vol.fileId, mine);
			return;
		}
		// A file this device has merged already, which differs only because old versions were made
		// smaller here (db.js: packHistories). It can be hundreds of MB, so it isn't fetched
		// to learn that: the small copy goes up in its place.
		if (known.has(vol.fileId) && mine.every(Boolean) && vol.rev && volumeRev(mine) === vol.rev && vol.ids.some((id) => packed.has(id))) {
			mine.forEach(take);
			unpacked = true;
			return;
		}
		// Most often: a card was edited here, and this file is the one from before the edit.
		const seen = vol.fileId && seenVolumes.get(vol.fileId);
		if (seen) {
			seen.forEach(take);
			return;
		}
		// Only now is the list of files needed (most syncs fetch no volume at all).
		if (!vol.fileId && !files) files = drive.listVolumeFiles().then((all) => new Map(all.map((f) => [volumeNumber(f.name), f])));
		const file = vol.fileId ? { id: vol.fileId } : (await files).get(vol.n);
		if (!file) throw new Error(`Volume ${vol.n} of the backup is missing`);
		// Parsed, summed and cleaned up in a worker (services/volume-read.js), once:
		// a plain volume isn't parsed on the page first just to see it isn't locked.
		const raw = await drive.downloadAppFile(file.id);
		let read = await readVolume(raw, { sum: !!vol.sum });
		// Locked (a password this device doesn't have throws, and the sync asks for it).
		if (read.sealed) read = await readVolume(await openBackup(raw), { sum: !!vol.sum });
		// A volume that is there but can't be read stops the sync (it tries again
		// later). Going on as if it were empty would send this device's copy up
		// over it, and a device that doesn't have those cards would lose them.
		if (!read.ok) throw new Error(`Volume ${vol.n} of the backup couldn't be read`);
		// A file that isn't what was committed stops the sync. Checked on the JSON as
		// written (`sum`), not on the cleaned-up cards: those differ between versions
		// of the app, and a device a version behind would stop for good.
		if (vol.sum && read.sum !== vol.sum) throw new Error(`Volume ${vol.n} did not match its committed contents`);
		const normalized = read.notes;
		if (read.unpacked) unpacked = true;
		if (normalized.length !== read.count) throw new Error(`Volume ${vol.n} did not match its committed contents`);
		// A list from before `sum` only has the cleaned-up digest. Volumes are never
		// rewritten (each upload is a new file, read by its id), so a difference here
		// is two versions of the app, not a changed file: note it and go on.
		if (!vol.sum && vol.digest && await volumeDigest(normalized) !== vol.digest) log("Synchronizer", `Volume ${vol.n} reads differently in this version of the app`, { level: "warn" });
		normalized.forEach(take);
		if (vol.fileId) seenVolumes.set(vol.fileId, normalized);
		fetched++;
	};
	await inParallel(list, VOLUMES_AT_ONCE, async (vol) => {
		// Signed out, offline, locked, or Google busy for one volume after another: the rest would only fail too.
		const hopeless = failure && (isNeedsSignIn(failure) || isNetworkError(failure) || failure instanceof LockedBackupError || busy >= BUSY_VOLUMES);
		if (hopeless) {
			unread.push(vol);
			return;
		}
		try {
			await oneHeavyAtATime(vol, () => readOne(vol));
		} catch (e) {
			unread.push(vol);
			if (isBusy(e)) busy++;
			// One that needs the person comes before one that only needs time.
			if (!failure || isNeedsSignIn(e) || e instanceof LockedBackupError) failure = e;
			report(`Volume ${vol.n} of the backup (${vol.ids.length} cards) could not be read`, e, { level: "warn", part: "Google Drive" });
		}
	});
	if (failure) {
		const left = new Set(unread.flatMap((vol) => vol.ids).filter((id) => !byId.has(id) && !out.has(id)));
		failure.part = { notes: [...out.values()], left: left.size };
		throw failure;
	}
	log("Synchronizer", `${fetched} of ${list.length} volume${list.length === 1 ? "" : "s"} fetched`, { level: "routine" });
	return { notes: [...out.values()], unpacked };
}

/** Download and parse the Drive copy: null if there is none yet, "same" if it
 *  hasn't changed since this device last saw it (nothing to download).
 *  `always` downloads it anyway (signing in). */
export async function pullRemote({ onIncoming = null } = {}) {
 const candidates = await drive.listBackups();
 // The backup's tag and its text, asked for together.
 const early = candidates.length ? quietly(drive.downloadBackup(candidates[0].id)) : null;
 expectedBackup = candidates.length ? await drive.backupMetadata(candidates[0]) : null;
 // The tag must never be newer than the text, or an upload would pass its check over cards
 // this device never read. The same time as in the list, read before the text, proves it isn't.
 const inStep = !!expectedBackup && sameTime(expectedBackup.modifiedTime, candidates[0].modifiedTime);
 extraBackups = await Promise.all(candidates.slice(1).map((file) => drive.backupMetadata(file)));
 if (!expectedBackup) {
  log("Synchronizer", "Google Drive has no backup yet");
  return null;
 }
 // Read the small manifest on every run. A persisted modifiedTime alone does
 // not restore this process's exact file references or verify a cold start.
 const copies = [];
 for (const file of candidates) {
  const remote = parseBackup(await openBackup(await (inStep && file === candidates[0] ? early : drive.downloadBackup(file.id))));
  if (!remote || remote.rejected) throw new Error("The backup could not be read; the existing copy was kept");
  if (remote.volumes) {
   // Cards made on another device: say how many are coming before their volumes download.
   const coming = onIncoming ? incomingIds({ volumes: remote.volumes, notes: state.notes, trash: state.trash, deleted: state.deleted }) : [];
   if (coming.length) onIncoming(coming);
   try {
    // `unpacked`: some old versions there still hold every photo again; the sync sends the small ones up.
    Object.assign(remote, await pullVolumes(remote.volumes));
   } catch (e) {
    if (e.part) Object.assign(e.part, { deleted: remote.deleted, name: remote.name });
    throw e;
   }
  }
  else remote.legacy = true;
  copies.push(remote);
 }
 const remote = copies.length > 1 ? { ...combineBackupCopies(copies), legacy: true } : copies[0];
 await rememberVolumes(remote.volumes || []);
 committedFileRefs = remote.fileRefs || {};
 committedKeep = remote.keep || {};
 committedTrash = remote.trash || [];
 remote.modifiedTime = expectedBackup.modifiedTime;
 return remote;
}

/** How long Drive keeps the files of cards that left the backup. */
export const KEEP_DAYS = 30;

/**
 * Cards that were in the backup and are in it no more (deleted, or deleted
 * forever from the Trash) keep their files on Drive for KEEP_DAYS, not the
 * usual day, so they can still be rescued (services/drive-download.js):
 *   - the old volume files they were in,
 *   - the pictures and other files that left with them,
 *   - and the cards that were only in the Trash, written to a volume file of
 *     their own (number 0, never listed), since their only copy was the
 *     backup file this write replaces.
 * Resolves the backup's `keep`: { fileId: until }, carried over from the last
 * one, with times already past dropped.
 */
async function keepAfterDrop(data, before, leftovers, fileRefs) {
	const keep = normalizeKeep(committedKeep);
	const now = new Set([...data.notes.map((n) => n.id), ...(data.trash || []).map((e) => e.note.id)]);
	const dropped = new Set([...before.flatMap((v) => v.ids), ...committedTrash.map((e) => e.note.id)].filter((id) => !now.has(id)));
	if (!dropped.size) return keep;
	const until = new Date(Date.now() + KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
	const left = new Set(leftovers.map((f) => f.id));
	for (const v of before) if (v.fileId && left.has(v.fileId) && v.ids.some((id) => dropped.has(id))) keep[v.fileId] = until;
	for (const [id, ref] of Object.entries(committedFileRefs)) if (!fileRefs[id]) keep[ref.id] = until;
	const lastCopies = committedTrash.filter((e) => dropped.has(e.note.id)).map((e) => e.note);
	if (lastCopies.length) {
		const saved = await drive.uploadVolumeFile(volumeFile(0), await sealBackup(volumeJson(EXPORT_SIGNATURE, 0, lastCopies), EXPORT_SIGNATURE));
		keep[saved.id] = until;
		log("Synchronizer", `${lastCopies.length} card${lastCopies.length === 1 ? "" : "s"} deleted from the Trash kept on Drive for ${KEEP_DAYS} days`, { level: "routine" });
	}
	return keep;
}

/**
 * Sends the backup up: locked with the password when this device has the
 * lock on; plain otherwise, saying when the lock was taken off (so other
 * devices take theirs off too).
 * `volumeFiles`: the listing of volume files, when it was asked for early.
 * `onSaved` runs as soon as other devices can read the new backup, before the clean-up.
 */
export async function pushBackup(data, { all = false, fileRefs = committedFileRefs, volumeFiles = null, onSaved = null } = {}) {
	const unlockedAt = await db.getSetting("backupUnlockedAt", "");
	// The cards go up in their volumes first, then the file that lists them:
	// another device never reads a list that names a volume not yet there.
	if (expectedBackup === undefined) expectedBackup = await drive.findBackup();
	const before = await knownVolumes();
	const { list, leftovers } = await pushVolumes(data.notes, { all, volumeFiles });
	// The tag read at the pull can be minutes old by now: files and volumes went up
	// since. If Drive's copy was last written at that same moment it is the copy
	// that was merged, so its tag as it is now is the one to check the write by.
	if (expectedBackup) {
		const fresh = await drive.backupMetadata(expectedBackup).catch((e) => {
			if (e.code === 404) return null; // deleted meanwhile
			throw e;
		});
		if (!fresh || fresh.modifiedTime !== expectedBackup.modifiedTime) {
			expectedBackup = undefined;
			const error = new Error("Drive changed during this sync; syncing again");
			error.code = 412;
			throw error;
		}
		expectedBackup = fresh;
	}
	const keep = await keepAfterDrop(data, before, leftovers, fileRefs);
	// `notes` stays, empty, so a version of the app from before volumes still reads the file.
	const plain = { ...data, version: 2, notes: [], volumes: list, fileRefs, ...(Object.keys(keep).length ? { keep } : {}), ...(unlockedAt ? { unlockedAt } : {}) };
	const sealed = await sealBackup(await jsonBlob(plain), EXPORT_SIGNATURE);
	const size = typeof sealed === "string" ? sealed.length : sealed.size;
	const creating = expectedBackup === null;
 const saved = await drive.uploadBackup(sealed, { expected: expectedBackup });
 if (creating) {
  const canonical = (await drive.listBackups())[0];
  if (canonical && canonical.id !== saved.id) { const error = new Error("Another device created the first backup; merging both copies"); error.code = 412; throw error; }
 }
 onSaved?.();
 for (const extra of extraBackups) await drive.deleteBackupCopy(extra).catch(noted("An extra copy of the backup could not be removed", { part: "Google Drive" }));
 extraBackups = [];
	 expectedBackup = undefined;
 committedFileRefs = fileRefs;
 committedKeep = keep;
 committedTrash = data.trash || [];
	await rememberVolumes(list);
	// Sizes, for Security & Data and Developer settings (before Drive's own packing).
	db.setSetting("prerequisitesSize", size);
	db.setSetting("lastBackupSize", size + list.reduce((sum, v) => sum + (v.bytes || 0), 0));
	// Volumes no card is in any more go last, once nothing lists them.
	if (cleanUpDue("volumes") && (await drive.listBackups()).length === 1) {
  const old = await db.getSetting("orphanVolumes", {});
  // Clear remembered orphan status for every file that the new commit references.
  for (const volume of list) delete old[volume.fileId];
  const plan = orphanPlan(leftovers, new Set([...list.map((v) => v.fileId), ...Object.keys(keep)]), old);
  await inParallel(plan.remove, VOLUMES_AT_ONCE, (file) => drive.deleteVolumeFile(file.id).catch(noted("An old backup file could not be removed", { part: "Google Drive" })));
  await db.setSetting("orphanVolumes", plan.noticed);
 }
	return saved;
}

const pause = () => new Promise((r) => setTimeout(r, 0));

/**
 * Sends up the volumes that differ from Drive's (`all`: every one).
 * Resolves { list, leftovers }: the list for the backup file, and the volume
 * files on Drive that no longer hold anything.
 */
async function pushVolumes(notes, { all = false, volumeFiles = null } = {}) {
	const known = await knownVolumes();
	const knownByN = new Map(known.map((v) => [v.n, v]));
	const plan = assignVolumes(notes, listMap(known));
	const allFiles = await (volumeFiles || drive.listVolumeFiles());
	 const files = new Map(allFiles.map((f) => [volumeNumber(f.name), f]));
	const stamp = await sealStamp();
	const list = [];
	let sent = 0;
	await inParallel([...plan], VOLUMES_AT_ONCE, async ([n, cards]) => {
		const rev = volumeRev(cards);
		const digest = await volumeDigest(cards);
		const ids = cards.map((c) => c.id);
		const was = knownByN.get(n);
		const file = was?.fileId ? allFiles.find((f) => f.id === was.fileId) : files.get(n);
		// As Drive has it: the same cards, the same versions, under the same lock.
		if (!all && was && was.fileId && file && was.digest === digest && (was.seal || "") === stamp && was.ids.length === ids.length) {
			list.push({ n, ids, rev, digest, ...(was.sum ? { sum: was.sum } : {}), fileId: was.fileId, bytes: was.bytes || 0, ...(stamp ? { seal: stamp } : {}) });
			return;
		}
		await pause(); // taps and scrolling go first
		const sealed = await sealBackup(volumeBlob(EXPORT_SIGNATURE, n, cards), EXPORT_SIGNATURE);
		const saved = await drive.uploadVolumeFile(volumeFile(n), sealed);
		seenVolumes.set(saved.id, cards);
		list.push({ n, ids, rev, digest, sum: await fileDigest(cards), fileId: saved.id, bytes: saved.size || 0, ...(stamp ? { seal: stamp } : {}) });
		sent++;
	});
	list.sort((a, b) => a.n - b.n);
	log("Synchronizer", `${sent} of ${list.length} volume${list.length === 1 ? "" : "s"} uploaded`, { level: "routine" });
	// Only volumes this device knew of and has merged: one it never read is never removed.
	const live = new Set(list.map((v) => v.fileId));
	 return { list, leftovers: allFiles.filter((f) => !live.has(f.id)) };
}

// A promise nobody may be waiting for yet: failing early is not an unhandled error, and awaiting it still throws.
function quietly(promise) {
	promise.catch(() => {});
	return promise;
}

/**
 * The three listings a sync needs next, asked for together. Only once the
 * backup is read: a waiting API change listed before it could be one the
 * backup already holds, and it would be made twice.
 */
export function listAhead({ volumes = false } = {}) {
	return {
		ops: quietly(drive.listApiOpFiles()),
		files: quietly(drive.listAttachmentFiles()),
		volumes: volumes ? quietly(drive.listVolumeFiles()) : null,
	};
}

// Leftover files wait a day before they are removed (models/orphans.js), so looking for them
// after every save only holds up the next one.
const CLEAN_UP_MS = 10 * 60 * 1000;
const cleanedAt = {};
function cleanUpDue(what) {
	if (Date.now() - (cleanedAt[what] || 0) < CLEAN_UP_MS) return false;
	cleanedAt[what] = Date.now();
	return true;
}

/** When Drive's copy was last written (null when there is none): checked just before an upload. */
export async function remoteVersion() {
	const existing = await drive.findBackup();
	return existing ? existing.modifiedTime || "" : null;
}

/**
 * Whether Drive holds something this device hasn't taken in: a backup newer
 * than the one it last merged, or changes waiting from the Extensions API.
 * Only small listings, nothing downloaded: the app asks this every minute
 * while it is open (controllers/sync.js: watchDrive).
 */
export async function driveMoved(doneOps = []) {
	const [modifiedTime, ops] = await Promise.all([remoteVersion(), drive.listApiOpFiles()]);
	if (ops.some((f) => !doneOps.includes(f.id))) return true;
	if (modifiedTime === null) return false;
	return !sameTime(modifiedTime, state.remoteSeen);
}

/** Drive's copy as of `modifiedTime` is one this device has merged. */
export async function seenRemote(modifiedTime) {
	state.remoteSeen = modifiedTime || "";
	await db.setSetting("remoteSeen", state.remoteSeen);
}

/**
 * Attachments back up as one Drive file each (services/google/drive.js), not inside the JSON
 * backup: the JSON stays small enough to pull on every sync, and a file goes
 * up or comes down once. Uploads what Drive lacks and removes Drive copies no
 * note or the home background collection uses any more (only once they're a day old, so a file another device
 * uploaded moments before its notes isn't taken for a leftover). Files this
 * device lacks are queued for fetchFiles, which brings them down in the
 * background, so the notes never wait for them.
 */
export async function pushFiles(data = null, { listing = null } = {}) {
	const wanted = att.attachmentIndex([...(data?.notes || state.notes), ...(data?.trash || state.trash).map((e) => e.note)]);
	const homeBackgrounds = data ? data.settings?.homeBackgrounds?.value || [] : await db.getSetting("homeBackgrounds", state.homeBackgrounds);
	if (Array.isArray(homeBackgrounds)) {
		for (const background of homeBackgrounds) {
			if (background && typeof background.id === "string" && background.id) wanted.set(background.id, background);
		}
	}
	const remote = await (listing || drive.listAttachmentFiles());
 const variant = await fileVariant();
 const byName = new Map(remote.map((file) => [file.name.slice(drive.FILE_PREFIX.length), file]));
 const here = new Set(await db.fileIds()), missing = [], uploads = [], refs = {};
 const byId = new Map(remote.map((file) => [file.id, file]));
 let complete = true;
 let lost = 0;
 for (const [id, meta] of wanted) {
  const reference = committedFileRefs[id];
  // On Drive under this lock already: the backup's own file, or one an earlier
  // sync sent up before its backup could follow (that file is used, not sent again).
  const current = (reference?.variant === variant ? byId.get(reference.id) : null) || byName.get(`${id}~${variant}`);
  if (current) { refs[id] = { id: current.id, variant }; if (!here.has(id)) missing.push([id, { driveId: current.id, meta }]); continue; }
  const fallback = byName.get(id) || remote.find((file) => file.name.startsWith(`${drive.FILE_PREFIX}${id}~`));
  if (here.has(id) || fallback) uploads.push({ id, meta, fallback });
  // Neither here nor on Drive: nothing can bring it back, so it can't hold up every sync after.
  else lost++;
 }
 if (lost) report(`${lost} picture${lost === 1 ? "" : "s"} or file${lost === 1 ? "" : "s"} could not be found`, null, { level: "warn", part: "Files", why: "Your cards point to them, but they are not on this device and not on Google Drive.", next: "Open the app on another device that still shows them and sync there. If none does, a downloaded backup may have them." });
 let failure = null;
 // Each file on its own: one that fails doesn't throw away the ones that went up.
 await inParallel(uploads, UPLOADS_AT_ONCE, async ({ id, meta, fallback }) => {
  try {
   let blob = await attFiles.blobFor(id);
   if (!blob && fallback) {
    blob = await openFile(await drive.downloadAttachmentFile(fallback.id), meta.type);
    await db.putFile({ id, name: meta.name, type: meta.type, size: blob.size, blob });
   }
   if (!blob) throw new Error("A required backup file is not available");
   const sealed = await sealFile(blob);
   const uploaded = await drive.uploadAttachmentFile(id, sealed, sealed === blob ? meta.type : "application/octet-stream", variant);
   refs[id] = { id: uploaded.id, variant };
  } catch (e) {
   report("A picture or file could not go up to Google Drive", e, { part: "Files" });
   failure = failure || e;
   complete = false;
   // The copy the backup already names stays named, so it is never collected as a leftover.
   const old = committedFileRefs[id];
   if (old && byId.has(old.id)) refs[id] = old;
  }
 });
 // Signed out or offline: the whole sync stops and says so.
 if (failure && (isNeedsSignIn(failure) || isNetworkError(failure))) throw failure;
 // Variants referenced by the previous manifest remain for in-flight readers.
 // Unreferenced note files can be removed after the same grace as before.
 missing.complete = complete; missing.refs = refs;
 missing.changed = Object.keys(refs).length !== Object.keys(committedFileRefs).length || Object.entries(refs).some(([id, ref]) => ref.id !== committedFileRefs[id]?.id || ref.variant !== committedFileRefs[id]?.variant);

	return missing;
}

const UPLOADS_AT_ONCE = 4;

/** Runs `fn` on every item, `limit` at a time. Rejects with the first error, once the running ones settle. */
async function inParallel(items, limit, fn) {
	let next = 0;
	let failed = null;
	const worker = async () => {
		while (next < items.length && !failed) {
			const item = items[next++];
			try {
				await fn(item);
			} catch (e) {
				failed = failed || e;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	if (failed) throw failed;
}

export function isNeedsSignIn(e) {
	return !!e && e.message === "needs_sign_in";
}

// What each browser's fetch says when no answer came back (Chrome, Firefox, Safari).
// Any other TypeError is a slip in the code, not the network, and must not read as offline.
const FETCH_FAILED = /failed to fetch|networkerror|load failed|network connection was lost|network request failed|internet connection appears to be offline/i;

/** The request never got an answer: a failed fetch, here or while renewing the token (services/google/auth.js). */
export function isNetworkError(e) {
	if (!e) return false;
	if (e instanceof TypeError) return FETCH_FAILED.test(e.message || "");
	return /^Could not reach Google/.test(e.message);
}

/** Called only after the manifest commits with its exact attachment file ids. */
export async function collectBackupFiles() {
 if (!cleanUpDue("files")) return;
 if ((await drive.listBackups()).length !== 1) return;
 const files = await drive.listAttachmentFiles();
 const live = new Set([...Object.values(committedFileRefs).map((row) => row.id), ...Object.keys(normalizeKeep(committedKeep))]);
 const old = await db.getSetting("orphanAttachments", {});
 for (const id of live) delete old[id];
 const plan = orphanPlan(files, live, old);
 await inParallel(plan.remove, UPLOADS_AT_ONCE, (file) => drive.deleteAttachmentFile(file.id).catch(noted("An old picture or file could not be removed from Google Drive", { part: "Google Drive" })));
 await db.setSetting("orphanAttachments", plan.noticed);
}
