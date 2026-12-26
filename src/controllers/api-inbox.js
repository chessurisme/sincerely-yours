// Taking in what was asked for through the Extensions API.
//
// The server leaves each change on Drive as a small file (models/api-ops.js)
// and never touches the backup. A sync calls takeInApiChanges() after it has
// merged Drive's copy: the changes are made here, as if this device had made
// them, and go up with the backup. Only then are the files removed
// (`clear`), so a change is never lost between the two. One taken in but not
// yet removed is remembered ("apiOpsDone"), so it isn't made twice.
import { noted, report } from "../models/problems.js";
import * as att from "../services/attachments.js";
import { applyOps } from "../models/api-ops.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { openFile } from "../services/backup-crypto.js";
import * as drive from "../services/google/drive.js";
import { dayKey } from "../utils/dates.js";

const DONE_KEY = "apiOpsDone";
const REMEMBER = 500;

/** The ids of the files the waiting changes add (the API wrote them as "sy-file-<id>"). */
function newFileIds(ops) {
	const ids = new Set();
	const take = (x) => {
		if (x && /^[\w-]{1,100}$/.test(x.id || "")) ids.add(x.id);
	};
	for (const op of ops) {
		if (op && op.type === "file.add") take(op.attachment);
		if (op && op.type === "create" && op.note) (op.note.attachments || []).forEach(take);
	}
	return ids;
}

/**
 * The cards that came in with files (the ones the API just added) get their
 * files read here: each file's size, picture shape and sound's length are
 * worked out (services/attachments.js: describe), and its bytes kept on this device.
 * Returns the notes, with those files described.
 */
async function readArrivingFiles(notes, arriving) {
	const fresh = notes.filter((n) => (n.attachments || []).some((a) => arriving.has(a.id)));
	if (!fresh.length) return notes;
	const onDrive = new Map((await drive.listAttachmentFiles()).map((f) => [f.name.slice(drive.FILE_PREFIX.length), f]));
	const described = new Map();
	for (const n of fresh) {
		const list = [];
		for (const meta of n.attachments) {
			const driveFile = arriving.has(meta.id) ? onDrive.get(meta.id) : null;
			if (!driveFile) {
				list.push(meta);
				continue;
			}
			const blob = await openFile(await drive.downloadAttachmentFile(driveFile.id), meta.type);
			const file = new File([blob], meta.name, { type: meta.type });
			let out = meta;
			try {
				out = { ...(await att.describe(file, meta.id)), name: meta.name };
			} catch (e) {
				report("A file sent by an app or agent could not be saved here", e, { level: "warn", part: "Sync" });
				/* the API's own note about the file stays: it's still kept */
			}
			await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: blob.size, blob });
			list.push(out);
		}
		described.set(n.id, list);
	}
	return notes.map((n) => (described.has(n.id) ? { ...n, attachments: described.get(n.id) } : n));
}

/**
 * Resolves null when nothing waits, else { changed, arrived, clear }:
 * how many cards and boxes changed, the ids of new cards, and a function
 * that removes the files from Drive (call it once the backup has gone up).
 * `listing`: the waiting files, when they were asked for early.
 */
export async function takeInApiChanges({ listing = null } = {}) {
	const files = await (listing || drive.listApiOpFiles());
	if (!files.length) return null;
	const clear = () => Promise.all(files.map((f) => drive.deleteAppFile(f.id).catch(noted("An old request file could not be removed from Google Drive", { part: "Sync" }))));
	const done = await db.getSetting(DONE_KEY, []);
	const fresh = files.filter((f) => !done.includes(f.id));
	if (!fresh.length) return { changed: 0, arrived: [], clear };
	const ops = [];
	for (const f of fresh) {
		try {
			ops.push(JSON.parse(await drive.downloadAppFile(f.id)));
		} catch (e) {
			// Not JSON: nothing to take in, and it is removed with the rest. Anything
			// else (no network, sign-in) stops here and is tried again next sync.
			if (!(e instanceof SyntaxError)) throw e;
			report("A change sent by an app or agent could not be read", e, { level: "warn", part: "Sync" });
		}
	}
	const had = new Set(state.notes.map((n) => n.id));
	const next = applyOps({ notes: state.notes, boxes: state.boxes, indexes: state.indexes, trash: state.trash, deleted: state.deleted }, ops);
	// A picture or sound that came in: its bytes are read here, for its size and shape,
	// and kept on this device as the app keeps every file. Done before anything is saved,
	// so a failure leaves the changes waiting for the next sync.
	const sized = await readArrivingFiles(next.notes, newFileIds(ops));
	// A new card is filed under the day it was made, by this device's clock.
	const notes = sized.map((n) => (had.has(n.id) || !next.changed.has(n.id) ? n : { ...n, dayKey: dayKey(new Date(n.createdAt)) }));
	const toPut = notes.filter((n) => next.changed.has(n.id));
	const trashChanged = next.removed.size || next.marksChanged || toPut.some((n) => state.deleted[n.id]);
	// One commit for the cards, Trash, boxes, Indexes and the list of files taken in, so a
	// failure leaves none of it half done; the screen changes only after it lands.
	// Each card's base is the copy this change was made from, so an edit made
	// meanwhile in another tab is reconciled rather than overwritten.
	const before = new Map(state.notes.map((n) => [n.id, n]));
	const settings = [];
	if (trashChanged) settings.push(["deleted", next.deleted, null, state.deleted], ["trash", next.trash, null, state.trash]);
	if (next.boxesChanged) settings.push(["boxes", next.boxes, null, state.boxes]);
	if (next.indexesChanged) settings.push(["indexes", next.indexes, null, state.indexes]);
	settings.push([DONE_KEY, [...done, ...fresh.map((f) => f.id)].slice(-REMEMBER)]);
	const saved = await db.commit({ put: toPut.map((note) => ({ note, base: before.get(note.id) || null, allowMissing: true })), remove: [...next.removed], settings }, { source: "api" });
	const savedById = new Map(saved.map((n) => [n.id, n]));
	state.notes = notes.map((n) => savedById.get(n.id) || n);
	if (trashChanged) {
		state.deleted = next.deleted;
		state.trash = next.trash;
	}
	if (next.boxesChanged) state.boxes = next.boxes;
	if (next.indexesChanged) state.indexes = next.indexes;
	const changed = toPut.length + next.removed.size + (next.boxesChanged ? 1 : 0) + (next.indexesChanged ? 1 : 0);
	log("Extensions API", `${ops.length} change${ops.length === 1 ? "" : "s"} taken in`, { level: changed ? "info" : "routine" });
	return { changed, arrived: toPut.filter((n) => !had.has(n.id)).map((n) => n.id), clear };
}
