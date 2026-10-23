// Talking to the Drive backup: the notes file and the attachments.
import * as att from "../models/attachments.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import * as drive from "./google/drive.js";

/** Download and parse the Drive copy, or null if there is none yet. */
export async function pullRemote() {
	const existing = await drive.findBackup();
	if (!existing) return null;
	return parseBackup(await drive.downloadBackup(existing.id));
}

/**
 * Attachments back up as one Drive file each (services/google/drive.js), not inside the JSON
 * backup: the JSON stays small enough to pull on every sync, and a file goes
 * up or comes down once. Uploads what Drive lacks, downloads what this device
 * lacks, and removes Drive copies no note uses any more (only once they're a
 * day old, so a file another device uploaded moments before its notes isn't
 * taken for a leftover). Returns how many files came down.
 */
export async function syncFiles() {
	const wanted = att.attachmentIndex(state.notes);
	const remote = await drive.listAttachmentFiles();
	const onDrive = new Map(remote.map((f) => [f.name.slice(drive.FILE_PREFIX.length), f]));
	const here = new Set(await db.fileIds());
	let fetched = 0;
	for (const [id, meta] of wanted) {
		const r = onDrive.get(id);
		if (here.has(id) && !r) {
			const blob = await att.blobFor(id);
			if (blob) await drive.uploadAttachmentFile(id, blob, meta.type);
		} else if (!here.has(id) && r) {
			const blob = await drive.downloadAttachmentFile(r.id);
			await db.putFile({ id, name: meta.name, type: meta.type, size: meta.size, blob });
			fetched++;
		}
	}
	const DAY = 24 * 60 * 60 * 1000;
	for (const [id, f] of onDrive) {
		if (!wanted.has(id) && Date.now() - Date.parse(f.createdTime) > DAY) await drive.deleteAttachmentFile(f.id).catch(() => {});
	}
	return fetched;
}

export function isNeedsSignIn(e) {
	return !!e && e.message === "needs_sign_in";
}
