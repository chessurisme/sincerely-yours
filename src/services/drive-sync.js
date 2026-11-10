// Talking to the Drive backup: the notes file and the attachments.
import * as att from "../models/attachments.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import * as drive from "./google/drive.js";
import { openBackup, sealBackup, sealFile, sealStamp } from "./backup-crypto.js";
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { jsonBlob } from "../utils/json-blob.js";
import { normalizeNotes, wins } from "../models/note-schema.js";
import { assignVolumes, listMap, normalizeVolumeList, volumeFile, volumeJson, volumeNumber, volumeRev } from "../models/volumes.js";
import { log } from "../models/telemetry.js";

// The backup is a small file of prerequisites (name, boxes, settings, the
// trash, what was deleted, and the list of volumes) plus the cards, fifty to
// a volume, each volume a file of its own (models/volumes.js). Drive's list
// of volumes as this device last saw it is kept ("volumeList"), so a sync
// knows which volumes it must send and which it can leave.
const LIST_KEY = "volumeList";
const VOLUMES_AT_ONCE = 4;
let knownList = null;

/** Drive's list of volumes as this device last saw it: [{ n, ids, rev, bytes, seal }]. */
export async function knownVolumes() {
	if (!knownList) knownList = normalizeVolumeList(await db.getSetting(LIST_KEY, [])) || [];
	return knownList;
}

async function rememberVolumes(list) {
	knownList = list;
	await db.setSetting(LIST_KEY, list);
}

/**
 * The cards in Drive's volumes. A volume whose cards this device already
 * has, the very same versions, isn't fetched: its cards are read from here.
 * A volume whose file is missing gives none (this device's copies go up again).
 */
async function pullVolumes(list) {
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const out = new Map();
	const take = (n) => {
		const cur = out.get(n.id);
		if (!cur || wins(n, cur)) out.set(n.id, n);
	};
	let files = null;
	let fetched = 0;
	await inParallel(list, VOLUMES_AT_ONCE, async (vol) => {
		const mine = vol.ids.map((id) => byId.get(id));
		if (vol.rev && mine.every(Boolean) && volumeRev(mine) === vol.rev) {
			mine.forEach(take);
			return;
		}
		// Only now is the list of files needed (most syncs fetch no volume at all).
		if (!files) files = drive.listVolumeFiles().then((all) => new Map(all.map((f) => [volumeNumber(f.name), f])));
		const file = (await files).get(vol.n);
		if (!file) return;
		let data = null;
		try {
			data = JSON.parse(await openBackup(await drive.downloadAppFile(file.id)));
		} catch (e) {
			// Locked with a password this device doesn't have: the sync asks for it.
			if (e && e.envelope) throw e;
			if (!(e instanceof SyntaxError)) throw e;
			data = null;
		}
		// A volume that is there but can't be read stops the sync (it tries again
		// later). Going on as if it were empty would send this device's copy up
		// over it, and a device that doesn't have those cards would lose them.
		if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) throw new Error(`Volume ${vol.n} of the backup couldn't be read`);
		normalizeNotes(data.notes).forEach(take);
		fetched++;
	});
	log("Synchronizer", `${fetched} of ${list.length} volume${list.length === 1 ? "" : "s"} fetched`, { level: "routine" });
	return [...out.values()];
}

/** Download and parse the Drive copy: null if there is none yet, "same" if it
 *  hasn't changed since this device last saw it (nothing to download).
 *  `always` downloads it anyway (signing in). */
export async function pullRemote({ always = false } = {}) {
	const existing = await drive.findBackup();
	if (!existing) return null;
	if (!always && existing.modifiedTime && existing.modifiedTime === state.remoteSeen) return "same";
	// A locked backup is opened with this device's key (or throws LockedBackupError).
	const remote = parseBackup(await openBackup(await drive.downloadBackup(existing.id)));
	if (!remote) return remote;
	if (remote.volumes) {
		// The cards are in volumes: bring down the ones this device doesn't have as they are.
		remote.notes = await pullVolumes(remote.volumes);
		await rememberVolumes(remote.volumes);
	} else {
		// A backup from before volumes (or written by an older version of the app):
		// its cards are in the file. The sync that follows splits it.
		remote.legacy = true;
		await rememberVolumes([]);
	}
	remote.modifiedTime = existing.modifiedTime;
	return remote;
}

/**
 * Sends the backup up: locked with the password when this device has the
 * lock on; plain otherwise, saying when the lock was taken off (so other
 * devices take theirs off too).
 */
export async function pushBackup(data, { all = false } = {}) {
	const unlockedAt = await db.getSetting("backupUnlockedAt", "");
	// The cards go up in their volumes first, then the file that lists them:
	// another device never reads a list that names a volume not yet there.
	const { list, leftovers } = await pushVolumes(data.notes, { all });
	// `notes` stays, empty, so a version of the app from before volumes still reads the file.
	const plain = { ...data, version: 2, notes: [], volumes: list, ...(unlockedAt ? { unlockedAt } : {}) };
	const sealed = await sealBackup(await jsonBlob(plain), EXPORT_SIGNATURE);
	const size = typeof sealed === "string" ? sealed.length : sealed.size;
	const saved = await drive.uploadBackup(sealed);
	await rememberVolumes(list);
	// Sizes, for Security & Data and Developer settings (before Drive's own packing).
	db.setSetting("prerequisitesSize", size);
	db.setSetting("lastBackupSize", size + list.reduce((sum, v) => sum + (v.bytes || 0), 0));
	// Volumes no card is in any more go last, once nothing lists them.
	await inParallel(leftovers, VOLUMES_AT_ONCE, (f) => drive.deleteVolumeFile(f.id).catch(() => {}));
	return saved;
}

const pause = () => new Promise((r) => setTimeout(r, 0));

/**
 * Sends up the volumes that differ from Drive's (`all`: every one).
 * Resolves { list, leftovers }: the list for the backup file, and the volume
 * files on Drive that no longer hold anything.
 */
async function pushVolumes(notes, { all = false } = {}) {
	const known = await knownVolumes();
	const knownByN = new Map(known.map((v) => [v.n, v]));
	const plan = assignVolumes(notes, listMap(known));
	const files = new Map((await drive.listVolumeFiles()).map((f) => [volumeNumber(f.name), f]));
	const stamp = await sealStamp();
	const list = [];
	let sent = 0;
	await inParallel([...plan], VOLUMES_AT_ONCE, async ([n, cards]) => {
		const rev = volumeRev(cards);
		const ids = cards.map((c) => c.id);
		const was = knownByN.get(n);
		const file = files.get(n);
		// As Drive has it: the same cards, the same versions, under the same lock.
		if (!all && was && file && was.rev === rev && (was.seal || "") === stamp && was.ids.length === ids.length) {
			list.push({ n, ids, rev, bytes: was.bytes || 0, ...(stamp ? { seal: stamp } : {}) });
			return;
		}
		await pause(); // taps and scrolling go first
		const sealed = await sealBackup(volumeJson(EXPORT_SIGNATURE, n, cards), EXPORT_SIGNATURE);
		const saved = await drive.uploadVolumeFile(volumeFile(n), sealed, file && file.id);
		list.push({ n, ids, rev, bytes: saved.size || 0, ...(stamp ? { seal: stamp } : {}) });
		sent++;
	});
	list.sort((a, b) => a.n - b.n);
	log("Synchronizer", `${sent} of ${list.length} volume${list.length === 1 ? "" : "s"} uploaded`, { level: "routine" });
	// Only volumes this device knew of and has merged: one it never read is never removed.
	return { list, leftovers: [...files].filter(([n]) => !plan.has(n) && knownByN.has(n)).map(([, f]) => f) };
}

/** When Drive's copy was last written (null when there is none): checked just before an upload. */
export async function remoteVersion() {
	const existing = await drive.findBackup();
	return existing ? existing.modifiedTime || "" : null;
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
export async function pushFiles() {
	const wanted = att.attachmentIndex(state.notes);
	const homeBackgrounds = await db.getSetting("homeBackgrounds", state.homeBackgrounds);
	if (Array.isArray(homeBackgrounds)) {
		for (const background of homeBackgrounds) {
			if (background && typeof background.id === "string" && background.id) wanted.set(background.id, background);
		}
	}
	const remote = await drive.listAttachmentFiles();
	const onDrive = new Map(remote.map((f) => [f.name.slice(drive.FILE_PREFIX.length), f]));
	const here = new Set(await db.fileIds());
	const missing = [];
	const toUpload = [];
	for (const [id, meta] of wanted) {
		const r = onDrive.get(id);
		if (here.has(id) && !r) toUpload.push([id, meta]);
		else if (!here.has(id) && r) missing.push([id, { driveId: r.id, meta }]);
	}
	// A few at a time, not one after another: many new cards' files go up much sooner.
	await inParallel(toUpload, UPLOADS_AT_ONCE, async ([id, meta]) => {
		const blob = await att.blobFor(id);
		// Scrambled first while the backup is locked.
		if (blob) {
			const sealed = await sealFile(blob);
			await drive.uploadAttachmentFile(id, sealed, sealed === blob ? meta.type : "application/octet-stream");
		}
	});
	const DAY = 24 * 60 * 60 * 1000;
	const leftovers = [...onDrive].filter(([id, f]) => !wanted.has(id) && Date.now() - Date.parse(f.createdTime) > DAY);
	await inParallel(leftovers, UPLOADS_AT_ONCE, ([, f]) => drive.deleteAttachmentFile(f.id).catch(() => {}));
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

/** The request never got an answer: a failed fetch, here or while renewing the token (services/google/auth.js). */
export function isNetworkError(e) {
	return e instanceof TypeError || (!!e && /^Could not reach Google/.test(e.message));
}
