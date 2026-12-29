// What one change on the live line holds, before it is locked and after it is opened
// (controllers/live-sync.js), and when a device may take it. Pure, no DOM.
import { isIndexDead } from "./index-merge.js";
import { normalizeIndexes } from "./index-rules.js";
import { normalizeNotes } from "./note-schema.js";
import { normalizeTrash } from "./trash.js";

/** More changes at once than this is an import or a restore: they go through Drive. */
export const MAX_CHANGES = 10;
/** Nor do several deletes at once: the merge from Drive asks first (models/merge-guard.js). */
export const MAX_DELETES = 4;
// The versions of a card a change says it was built on.
const MAX_OVER = 20;

const ID_RE = /^[\w-]{1,100}$/;

/**
 * What this device has already told or been told, so only its own new changes go out.
 * `settle(here)` takes everything as known; `fresh(here)` says what changed since and
 * takes that as known too. `over(id)`: the versions of a card this device's copy grew from.
 */
export function createTrail() {
	const cards = new Map(); // id → its versions (updatedAt), oldest first
	const indexes = new Map();
	let marks = {};
	const sweep = ({ notes = [], deleted = marks, indexes: lists = [] }) => {
		const out = { notes: [], made: [], gone: [], indexes: [] };
		for (const n of notes) {
			const seen = cards.get(n.id);
			if (seen && seen[seen.length - 1] === n.updatedAt) continue;
			out.notes.push(n.id);
			if (!seen) out.made.push(n.id);
			cards.set(n.id, [...(seen || []), n.updatedAt].slice(-MAX_OVER));
		}
		if (deleted !== marks) {
			for (const id of Object.keys(deleted)) if (deleted[id] !== marks[id]) out.gone.push(id);
			marks = { ...deleted };
		}
		for (const x of lists) {
			if (indexes.get(x.id) === x.updatedAt) continue;
			indexes.set(x.id, x.updatedAt);
			out.indexes.push(x.id);
		}
		return out;
	};
	return { settle: (here) => void sweep(here), fresh: sweep, over: (id) => cards.get(id) || [] };
}

/**
 * One changed thing as it is now, to seal: { note, over }, { id, at, over, entry? } for a
 * delete (`entry`: what the Trash keeps), or { index }. Null when it is gone again.
 */
export function changeOf(kind, id, here, over) {
	if (kind === "note") {
		const note = here.notes.find((n) => n.id === id);
		return note ? { note, over } : null;
	}
	if (kind === "index") {
		const index = here.indexes.find((x) => x.id === id);
		return index ? { index } : null;
	}
	const at = here.deleted[id];
	if (!at || here.notes.some((n) => n.id === id)) return null;
	const entry = here.trash.find((e) => e.note.id === id && e.trashedAt === at);
	return { id, at, over, ...(entry ? { entry } : {}) };
}

/**
 * An opened change as a merge takes it (models/merge.js: mergeRemote), or null when this
 * device should wait for Drive. A card is only taken when the copy here is one the change
 * was built on: a copy changed here too is settled by Drive, one writer at a time.
 */
export function readChange(change, { notes = [], deleted = {} } = {}) {
	if (!change || typeof change !== "object") return null;
	const none = { notes: [], trash: [], deleted: {}, boxes: [], indexes: [], settings: {} };
	const over = Array.isArray(change.over) ? change.over : [];
	const hereNow = (id) => notes.find((n) => n.id === id);
	if (change.note) {
		const [note] = normalizeNotes([change.note]);
		if (!note || (deleted[note.id] || "") >= note.updatedAt) return null;
		const cur = hereNow(note.id);
		if (cur && (cur.updatedAt >= note.updatedAt || !over.includes(cur.updatedAt))) return null;
		// A note whose card isn't here would show as a card of its own, and it is that card that says if it's private.
		if (note.parentId && !hereNow(note.parentId)) return null;
		return { ...none, notes: [note] };
	}
	if (change.index) {
		const indexes = normalizeIndexes([change.index]);
		return indexes.length && !isIndexDead(indexes[0], deleted) ? { ...none, indexes } : null;
	}
	const { id, at } = change;
	if (typeof id !== "string" || !ID_RE.test(id) || typeof at !== "string" || !Number.isFinite(Date.parse(at)) || (deleted[id] || "") >= at) return null;
	const cur = hereNow(id);
	if (cur && !over.includes(cur.updatedAt)) return null;
	const trash = normalizeTrash(change.entry ? [change.entry] : []).filter((e) => e.note.id === id);
	return { ...none, deleted: { [id]: at }, trash };
}
