// A copy of the cards, the Trash and the boxes, taken on this device once a
// day, so a mistake (or a sync that carried one in) can be undone without
// anyone remembering to download a backup. Kept in the "copies" store, one
// row a day: { id: dayKey, at, cards, trash, files, blob }. `blob` is the
// JSON, gzipped where the browser can. The pictures are not copied: their ids
// go in the "copyFiles" setting, which keeps this device from clearing them
// (db.js: collectFiles) while any copy still points at them.
import { attachmentIndex } from "./attachments.js";
import { db } from "./db.js";
import { state } from "./state.js";
import { dayKey } from "../utils/dates.js";

const STORE = "copies";
/** The newest copies kept, one a day. */
export const COPIES_KEPT = 7;
/** An older copy with more cards than any newer one is kept too, this long. */
export const BIGGEST_KEPT_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
/** Today's copy is taken again, with the day's changes, at most this often. */
export const REFRESH_HOURS = 6;

async function pack(text) {
	if (typeof CompressionStream === "undefined") return new Blob([text], { type: "application/json" });
	const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
	return new Blob([await new Response(stream).arrayBuffer()], { type: "application/gzip" });
}

async function unpack(blob) {
	if (blob.type !== "application/gzip") return blob.text();
	return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

/** A short stamp of what a copy holds, so an unchanged day isn't copied again. */
function stampOf(notes, trash, boxes) {
	let s = `${notes.length}|${trash.length}|${boxes.length}`;
	for (const n of notes) s += `|${n.id}@${n.updatedAt}`;
	for (const e of trash) s += `|t${e.note.id}@${e.trashedAt}`;
	for (const b of boxes) s += `|b${b.id}@${b.updatedAt}`;
	return s;
}

/**
 * Which copies to keep: the newest COPIES_KEPT, and of the older ones the one
 * with the most cards, while it is under BIGGEST_KEPT_DAYS old and has more
 * than every kept one (the copy from before a big delete, a week on).
 */
export function copiesToKeep(rows, now = Date.now()) {
	const newest = [...rows].sort((a, b) => b.at.localeCompare(a.at));
	const kept = newest.slice(0, COPIES_KEPT);
	const most = Math.max(0, ...kept.map((r) => r.cards + r.trash));
	const older = newest.slice(COPIES_KEPT).filter((r) => now - Date.parse(r.at) < BIGGEST_KEPT_DAYS * DAY && r.cards + r.trash > most);
	if (older.length) kept.push(older.reduce((a, b) => (b.cards + b.trash > a.cards + a.trash ? b : a)));
	return kept;
}

/**
 * Takes today's copy, unless there is nothing to copy or nothing changed
 * since the last one. Never lets an empty device push good copies out.
 * Resolves the row written, or null.
 */
export async function takeDailyCopy(now = new Date()) {
	const notes = state.notes;
	const trash = state.trash;
	const boxes = state.boxes;
	if (!notes.length && !trash.length) return null;
	const stamp = stampOf(notes, trash, boxes);
	const rows = await db.allRows(STORE);
	const last = rows.sort((a, b) => b.at.localeCompare(a.at))[0];
	if (last && last.stamp === stamp) return null;
	// One copy a day, and a later one never replaces a fuller one from the same
	// day: after a big delete, the copy from before it is the one that matters.
	const today = rows.find((r) => r.id === dayKey(now));
	if (today && notes.length + trash.length < today.cards + today.trash) return null;
	// Copying writes out every card (pictures kept in their text too): on a big
	// collection that held a phone up at every open. Once a day is the promise;
	// today's copy is brought up to date only after a few hours.
	if (today && now.getTime() - Date.parse(today.at) < REFRESH_HOURS * 60 * 60 * 1000) return null;
	const files = [...attachmentIndex([...notes, ...trash.map((e) => e.note)]).keys()];
	const row = { id: dayKey(now), at: now.toISOString(), stamp, cards: notes.length, trash: trash.length, files, blob: await pack(JSON.stringify({ notes, trash, boxes })) };
	const keep = copiesToKeep([...rows.filter((r) => r.id !== row.id), row], now.getTime());
	const keepIds = new Set(keep.map((r) => r.id));
	await db.putRows(STORE, [row]);
	const drop = rows.filter((r) => !keepIds.has(r.id)).map((r) => r.id);
	if (drop.length) await db.deleteRows(STORE, drop);
	await db.setSetting("copyFiles", [...new Set(keep.flatMap((r) => r.files))]);
	return row;
}

/** The copies, newest first, without their contents: [{ id, at, cards, trash }]. */
export async function listCopies() {
	const rows = await db.allRows(STORE);
	return rows.sort((a, b) => b.at.localeCompare(a.at)).map(({ id, at, cards, trash }) => ({ id, at, cards, trash }));
}

/**
 * What a copy can bring back: its cards and Trash cards that are not live
 * here now, and its boxes this device no longer has. { notes, boxes }.
 */
export async function missingFrom(id) {
	const row = await db.getRow(STORE, id);
	if (!row) return { notes: [], boxes: [] };
	const data = JSON.parse(await unpack(row.blob));
	const live = new Set(state.notes.map((n) => n.id));
	const notes = [...data.notes, ...(data.trash || []).map((e) => e.note)].filter((n, i, all) => !live.has(n.id) && all.findIndex((m) => m.id === n.id) === i);
	const haveBoxes = new Set(state.boxes.map((b) => b.id));
	return { notes, boxes: (data.boxes || []).filter((b) => !haveBoxes.has(b.id)) };
}
