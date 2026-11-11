// Taking in what was asked for through the Extensions API.
//
// The server leaves each change on Drive as a small file (models/api-ops.js)
// and never touches the backup. A sync calls takeInApiChanges() after it has
// merged Drive's copy: the changes are made here, as if this device had made
// them, and go up with the backup. Only then are the files removed
// (`clear`), so a change is never lost between the two. One taken in but not
// yet removed is remembered ("apiOpsDone"), so it isn't made twice.
import { applyOps } from "../models/api-ops.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import * as drive from "../services/google/drive.js";
import { dayKey } from "../utils/dates.js";

const DONE_KEY = "apiOpsDone";
const REMEMBER = 500;

/**
 * Resolves null when nothing waits, else { changed, arrived, clear }:
 * how many cards and boxes changed, the ids of new cards, and a function
 * that removes the files from Drive (call it once the backup has gone up).
 */
export async function takeInApiChanges() {
	const files = await drive.listApiOpFiles();
	if (!files.length) return null;
	const clear = () => Promise.all(files.map((f) => drive.deleteAppFile(f.id).catch(() => {})));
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
		}
	}
	const had = new Set(state.notes.map((n) => n.id));
	const next = applyOps({ notes: state.notes, boxes: state.boxes, trash: state.trash, deleted: state.deleted }, ops);
	// A new card is filed under the day it was made, by this device's clock.
	const notes = next.notes.map((n) => (had.has(n.id) || !next.changed.has(n.id) ? n : { ...n, dayKey: dayKey(new Date(n.createdAt)) }));
	const toPut = notes.filter((n) => next.changed.has(n.id));
	if (toPut.length) await db.putNotes(toPut, { source: "api" });
	for (const id of next.removed) await db.deleteNote(id, { source: "api" });
	state.notes = notes;
	if (next.removed.size || toPut.some((n) => state.deleted[n.id])) {
		state.deleted = next.deleted;
		state.trash = next.trash;
		await db.setSetting("deleted", state.deleted);
		await db.setSetting("trash", state.trash);
	}
	if (next.boxesChanged) {
		state.boxes = next.boxes;
		await db.setSetting("boxes", state.boxes);
	}
	await db.setSetting(DONE_KEY, [...done, ...fresh.map((f) => f.id)].slice(-REMEMBER));
	const changed = toPut.length + next.removed.size + (next.boxesChanged ? 1 : 0);
	log("Extensions API", `${ops.length} change${ops.length === 1 ? "" : "s"} taken in`, { level: changed ? "info" : "routine" });
	return { changed, arrived: toPut.filter((n) => !had.has(n.id)).map((n) => n.id), clear };
}
