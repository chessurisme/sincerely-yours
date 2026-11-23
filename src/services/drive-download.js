// Developer > Download what's on Google Drive: the backup read straight from
// Drive, never from this device, and saved as a recovery archive (the same
// ZIP Settings > Data downloads and imports). The cards come out of every
// volume; the pictures and other files come down one by one. It only reads:
// nothing on Drive or on this device changes. Loaded with the Developer page.
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { parseBackup } from "../models/backup.js";
import { db } from "../models/db.js";
import { wins } from "../models/note-schema.js";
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
	const { volumes: _list, fileRefs: _refs, ...rest } = head;
	const data = { ...rest, notes };
	const read = parseBackup(data);
	if (!read || read.rejected) throw new Error("The backup on Google Drive couldn't be read");
	const backgrounds = read.settings?.homeBackgrounds?.value;
	const wanted = [...wantedFiles(read, Array.isArray(backgrounds) ? backgrounds : []).values()];

	// Where each file sits on Drive: the copy the backup names, else any copy by its id.
	const refs = (head.fileRefs && typeof head.fileRefs === "object" && head.fileRefs) || {};
	const onDrive = await drive.listAttachmentFiles();
	const byDriveId = new Map(onDrive.map((f) => [f.id, f]));
	const byName = new Map(onDrive.map((f) => [f.name.slice(drive.FILE_PREFIX.length), f]));
	const find = (id) => byDriveId.get(refs[id]?.id) || byName.get(id) || onDrive.find((f) => f.name.startsWith(`${drive.FILE_PREFIX}${id}~`));

	const blobs = [];
	let done = 0;
	let missing = 0;
	onStep(0, wanted.length);
	await each(wanted, async (meta) => {
		const there = find(meta.id);
		let blob = null;
		if (there) blob = await openFile(await drive.downloadAttachmentFile(there.id), meta.type);
		// Not on Drive: this device's own copy is the same file, if it has one.
		else blob = (await db.getFile(meta.id))?.blob || null;
		if (blob) blobs.push([meta, blob]);
		else missing++;
		onStep(++done, wanted.length);
	});
	return { blob: await buildArchive(data, blobs), cards: notes.length, files: blobs.length, missing };
}
