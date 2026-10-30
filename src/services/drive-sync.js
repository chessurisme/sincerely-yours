// Talking to the Drive backup: the notes file and the attachments.
import * as att from "../models/attachments.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import * as drive from "./google/drive.js";

/** Download and parse the Drive copy: null if there is none yet, "same" if it
 *  hasn't changed since this device last saw it (nothing to download).
 *  `always` downloads it anyway (signing in). */
export async function pullRemote({ always = false } = {}) {
	const existing = await drive.findBackup();
	if (!existing) return null;
	if (!always && existing.modifiedTime && existing.modifiedTime === state.remoteSeen) return "same";
	const remote = parseBackup(await drive.downloadBackup(existing.id));
	if (remote) remote.modifiedTime = existing.modifiedTime;
	return remote;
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
	for (const [id, meta] of wanted) {
		const r = onDrive.get(id);
		if (here.has(id) && !r) {
			const blob = await att.blobFor(id);
			if (blob) await drive.uploadAttachmentFile(id, blob, meta.type);
		} else if (!here.has(id) && r) missing.push([id, { driveId: r.id, meta }]);
	}
	const DAY = 24 * 60 * 60 * 1000;
	for (const [id, f] of onDrive) {
		if (!wanted.has(id) && Date.now() - Date.parse(f.createdTime) > DAY) await drive.deleteAttachmentFile(f.id).catch(() => {});
	}
	return missing;
}

export function isNeedsSignIn(e) {
	return !!e && e.message === "needs_sign_in";
}

/** The request never got an answer: a failed fetch, here or while renewing the token (services/google/auth.js). */
export function isNetworkError(e) {
	return e instanceof TypeError || (!!e && /^Could not reach Google/.test(e.message));
}
