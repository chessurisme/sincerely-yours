// Talking to the Drive backup: the notes file and the attachments.
import * as att from "../models/attachments.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import * as drive from "./google/drive.js";
import { openBackup, sealBackup, sealFile } from "./backup-crypto.js";
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { jsonBlob } from "../utils/json-blob.js";

/** Download and parse the Drive copy: null if there is none yet, "same" if it
 *  hasn't changed since this device last saw it (nothing to download).
 *  `always` downloads it anyway (signing in). */
export async function pullRemote({ always = false } = {}) {
	const existing = await drive.findBackup();
	if (!existing) return null;
	if (!always && existing.modifiedTime && existing.modifiedTime === state.remoteSeen) return "same";
	// A locked backup is opened with this device's key (or throws LockedBackupError).
	const remote = parseBackup(await openBackup(await drive.downloadBackup(existing.id)));
	if (remote) remote.modifiedTime = existing.modifiedTime;
	return remote;
}

/**
 * Sends the backup up: locked with the password when this device has the
 * lock on; plain otherwise, saying when the lock was taken off (so other
 * devices take theirs off too).
 */
export async function pushBackup(data) {
	const unlockedAt = await db.getSetting("backupUnlockedAt", "");
	const plain = unlockedAt ? { ...data, unlockedAt } : data;
	// Made a card at a time (utils/json-blob.js): one JSON.stringify of every
	// card froze phones for most of a second before each upload.
	const sealed = await sealBackup(await jsonBlob(plain), EXPORT_SIGNATURE);
	// Its size, for Security & Data (before Drive's own packing).
	db.setSetting("lastBackupSize", typeof sealed === "string" ? sealed.length : sealed.size);
	return drive.uploadBackup(sealed);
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
 * note uses any more (only once they're a day old, so a file another device
 * uploaded moments before its notes isn't taken for a leftover). Files this
 * device lacks are queued for fetchFiles, which brings them down in the
 * background, so the notes never wait for them.
 */
export async function pushFiles() {
	const wanted = att.attachmentIndex(state.notes);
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
