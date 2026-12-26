// Developer > Download what's on Google Drive: the backup read straight from
// Drive, never from this device, and saved as a recovery archive (the same
// ZIP Settings > Data downloads and imports). The cards come out of every
// volume; the pictures and other files come down one by one. It only reads:
// nothing on Drive or on this device changes. Loaded with the Developer page.
import { report } from "../models/problems.js";
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { afterMarks } from "../models/merge-guard.js";
import { normalizeNotes, wins } from "../models/note-schema.js";
import { normalizeVolumeList, volumeNumber } from "../models/volumes.js";
import { buildArchive, wantedFiles } from "./backup-archive.js";
import { openBackup, openFile } from "./backup-crypto.js";
import * as drive from "./google/drive.js";

const AT_ONCE = 4;

/** Runs `fn` on every item, a few at a time. Rejects with the first error. */
async function each(items, fn) {
	let next = 0;
	const worker = async () => {
		while (next < items.length) await fn(items[next++]);
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
}

/** The cards in Drive's volumes, each card once (the newer copy, as a sync keeps). */
async function volumeCards(list) {
	let files = null;
	const byId = new Map();
	await each(list, async (vol) => {
		if (!vol.fileId && !files) files = drive.listVolumeFiles().then((all) => new Map(all.map((f) => [volumeNumber(f.name), f])));
		const where = vol.fileId ? { id: vol.fileId } : (await files).get(vol.n);
		if (!where) throw new Error(`Volume ${vol.n} is missing on Google Drive`);
		const data = JSON.parse(await openBackup(await drive.downloadAppFile(where.id)));
		if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) throw new Error(`Volume ${vol.n} couldn't be read`);
		for (const note of data.notes) {
			const cur = byId.get(note.id);
			if (!cur || wins(note, cur)) byId.set(note.id, note);
		}
	});
	return [...byId.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/**
 * Brings back cards that were deleted, from every volume file still on Drive,
 * listed or not. A delete leaves its old volumes behind for a day before a
 * sync clears them away (models/orphans.js), so this works only in that time.
 * Each card comes back once, its newest copy, with its pictures, and with a
 * fresh `updatedAt`: the delete markers on Drive and on other devices are
 * older than that, so the next sync keeps the cards instead of deleting them
 * again. Resolves { blob, cards, files, missing, unread }; `unread` counts
 * volume files that couldn't be opened (locked under a lost password, or broken).
 */
export async function rescueDriveArchive(onStep = () => {}) {
	const [file] = await drive.listBackups();
	const head = file ? JSON.parse(await openBackup(await drive.downloadBackup(file.id))) : { app: EXPORT_SIGNATURE, version: 2, notes: [], boxes: [], trash: [], deleted: {}, settings: {} };
	const volumes = await drive.listVolumeFiles();
	const byId = new Map();
	const take = (note) => {
		const cur = byId.get(note.id);
		if (!cur || wins(note, cur)) byId.set(note.id, note);
	};
	normalizeNotes(Array.isArray(head.notes) ? head.notes : []).forEach(take);
	let read = 0;
	let unread = 0;
	onStep("cards", 0, volumes.length);
	await each(volumes, async (vol) => {
		try {
			const data = JSON.parse(await openBackup(await drive.downloadAppFile(vol.id)));
			if (data && data.app === EXPORT_SIGNATURE && Array.isArray(data.notes)) normalizeNotes(data.notes).forEach(take);
			else unread++;
		} catch (e) {
			// Signed out or offline: stop, rather than count everything as lost.
			if (e && (e.message === "needs_sign_in" || e instanceof TypeError)) throw e;
			report("An old backup file on Google Drive could not be opened", e, { level: "warn", part: "Recovery" });
			unread++;
		}
		onStep("cards", ++read, volumes.length);
	});
	// Newer than every delete marker, even one from a device whose clock runs ahead.
	const now = afterMarks(head.deleted);
	const notes = [...byId.values()].map((n) => ({ ...n, updatedAt: now })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	const { volumes: _list, fileRefs: _refs, ...rest } = head;
	// No delete markers go in: the cards in this file are the ones wanted back.
	return withFiles({ ...rest, notes, deleted: {} }, {}, (done, total) => onStep("files", done, total), { unread });
}

/** The archive for `data`, with every file it uses fetched from Drive (or from this device). */
async function withFiles(data, refs, onStep, extra = {}) {
	const read = parseBackup(data);
	if (!read || read.rejected) throw new Error("The backup on Google Drive couldn't be read");
	const backgrounds = read.settings?.homeBackgrounds?.value;
	const wanted = [...wantedFiles(read, Array.isArray(backgrounds) ? backgrounds : []).values()];
	const onDrive = await drive.listAttachmentFiles();
	const byDriveId = new Map(onDrive.map((f) => [f.id, f]));
	// Every copy of a file on Drive: the backup's own first, then any other (an older lock's, say).
	const copiesOf = (id) => {
		const named = onDrive.filter((f) => f.name === `${drive.FILE_PREFIX}${id}` || f.name.startsWith(`${drive.FILE_PREFIX}${id}~`));
		const ref = byDriveId.get(refs[id]?.id);
		return ref ? [ref, ...named.filter((f) => f !== ref)] : named;
	};
	const blobs = [];
	let done = 0;
	let missing = 0;
	onStep(0, wanted.length);
	await each(wanted, async (meta) => {
		let blob = null;
		for (const copy of copiesOf(meta.id)) {
			try {
				blob = await openFile(await drive.downloadAttachmentFile(copy.id), meta.type);
				break;
			} catch (e) {
				// Signed out or offline: stop, rather than count everything as lost.
				if (e && (e.message === "needs_sign_in" || e instanceof TypeError)) throw e;
				report("A copy of a picture or file on Google Drive could not be opened", e, { level: "warn", part: "Recovery" });
			}
		}
		// Not on Drive: this device's own copy is the same file, if it has one.
		if (!blob) blob = (await db.getFile(meta.id))?.blob || null;
		if (blob) blobs.push([meta, blob]);
		else missing++;
		onStep(++done, wanted.length);
	});
	return { blob: await buildArchive(data, blobs), cards: read.notes.length, files: blobs.length, missing, ...extra };
}

/**
 * Drive's backup as a recovery archive. `onStep(done, total)` follows the
 * files as they come down. Resolves { blob, cards, files, missing }, or null
 * when there is no backup. `missing` counts files Drive no longer has and
 * this device doesn't either: the archive then can't be imported as a whole,
 * so the page says so.
 */
export async function downloadDriveArchive(onStep = () => {}) {
	const [file] = await drive.listBackups();
	if (!file) return null;
	const head = JSON.parse(await openBackup(await drive.downloadBackup(file.id)));
	const list = normalizeVolumeList(head.volumes) || [];
	// A backup from before volumes keeps its cards in this one file.
	const notes = list.length ? await volumeCards(list) : Array.isArray(head.notes) ? head.notes : [];
	const { volumes: _list, fileRefs: refs, ...rest } = head;
	return withFiles({ ...rest, notes }, (refs && typeof refs === "object" && refs) || {}, onStep);
}
