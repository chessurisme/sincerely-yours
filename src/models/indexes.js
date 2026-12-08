// The person's Indexes, kept in settings ("indexes") and sent up with the
// backup beside the boxes (models/backup.js, models/merge.js). The rules are
// in models/index-rules.js; this keeps them in state and on the device.
// Dismissed suggestions are a synced setting ("indexDismissed": { key: when }),
// so a "no thanks" on one device holds on every device.
import { trustedISO } from "./clock.js";
import { db, uid } from "./db.js";
import { addEntry, makeIndex, mergeIndexLists, moveEntry, normalizeIndexes, removeEntry, setSort, shelvesToIndexes, smartIndex, sortIndexes, suggestIndexes, togglePinned } from "./index-rules.js";
import { TYPE_LABEL } from "./card-types.js";
import { cardType } from "./note.js";
import { shortName } from "./on-this-day.js";
import { state } from "./state.js";

export function findIndex(id) {
	return state.indexes.find((x) => x.id === id) || null;
}

function save() {
	return db.setSetting("indexes", state.indexes);
}

async function put(index) {
	state.indexes = sortIndexes([...state.indexes.filter((x) => x.id !== index.id), index]);
	await save();
	return index;
}

/** Makes an Index. Only ever called from a person's yes (controllers/indexes.js). */
export function createIndex({ name, about = null, follow = false, noteIds = [], indexIds = [] }) {
	return put(makeIndex({ id: uid(), name, about, follow, noteIds, indexIds, now: new Date().toISOString() }));
}

/** Runs `change` on the Index and keeps the result, if it changed anything. */
export async function changeIndex(id, change) {
	const index = findIndex(id);
	if (!index) return null;
	const next = change(index);
	if (next === index) return index;
	return put({ ...next, updatedAt: next.updatedAt === index.updatedAt ? new Date().toISOString() : next.updatedAt });
}

export const addToIndex = (id, kind, itemId) => changeIndex(id, (x) => addEntry(x, kind, itemId));
export const removeFromIndex = (id, kind, itemId) => changeIndex(id, (x) => removeEntry(x, kind, itemId));
export const moveInIndex = (id, from, to) => changeIndex(id, (x) => moveEntry(x, from, to));
export const pinIndex = (id) => changeIndex(id, (x) => togglePinned(x));
export const sortIndex = (id, sort) => changeIndex(id, (x) => setSort(x, sort, entryFacts()));

/** What the Smart Indexer follows (a tag or a pattern over tags), and whether it is on. */
export const followIndex = (id, about, follow) =>
	changeIndex(id, (x) => {
		const { about: _a, follow: _f, ...rest } = x;
		// Turned on, it follows from now: the cards that fit already are added by the caller.
		return { ...rest, ...(about ? { about } : {}), ...(about && follow ? { follow: true, approvedAt: new Date().toISOString() } : {}) };
	});

// ---- Undo (Ctrl+Z on an Index page) -------------------------------------------
// A sort, a move by hand or a move into or out of a section keeps how the
// Indexes it changed were just before, newest last; Undo puts the last back.
const undos = [];

/** Keeps the Indexes `ids` as they are now, to put back with undoIndexes(). */
export function rememberIndexes(ids, label) {
	const before = ids.map(findIndex).filter(Boolean);
	if (!before.length) return;
	undos.push({ before, label });
	if (undos.length > 20) undos.shift();
}

/** Puts back the last change kept. Returns its label, or "" when there is none. */
export async function undoIndexes() {
	const last = undos.pop();
	if (!last) return "";
	const now = new Date().toISOString();
	const back = last.before.map((x) => ({ ...x, updatedAt: now }));
	const ids = new Set(back.map((x) => x.id));
	state.indexes = sortIndexes([...state.indexes.filter((x) => !ids.has(x.id)), ...back]);
	await save();
	return last.label;
}

/**
 * What an Index's sort reads about each entry (models/index-rules.js:
 * orderedEntries): its name, when it last changed, and its kind's word.
 * Worked out once per state.notes and state.indexes.
 */
let factsMemo = { notes: null, indexes: null, facts: null };
export function entryFacts() {
	if (factsMemo.notes === state.notes && factsMemo.indexes === state.indexes) return factsMemo.facts;
	const notes = new Map(state.notes.map((n) => [n.id, n]));
	const indexes = new Map(state.indexes.map((x) => [x.id, x]));
	const of = (e) => (e.kind === "note" ? notes.get(e.id) : indexes.get(e.id));
	const facts = {
		name: (e) => {
			const x = of(e);
			return !x ? "" : e.kind === "note" ? shortName(x) : x.name;
		},
		modified: (e) => {
			const x = of(e);
			return (x && (x.editedAt || x.updatedAt)) || e.addedAt;
		},
		type: (e) => {
			const x = of(e);
			if (!x) return "";
			return e.kind === "index" ? "Index" : TYPE_LABEL[cardType(x)] || "Note";
		},
	};
	factsMemo = { notes: state.notes, indexes: state.indexes, facts };
	return facts;
}

/** Deletes the Index alone: never a card. Other Indexes that pointed to it drop that entry. */
export async function deleteIndex(id) {
	const now = new Date().toISOString();
	const gone = findIndex(id);
	state.indexes = state.indexes.filter((x) => x.id !== id).map((x) => removeEntry(x, "index", id, now));
	// The boxes it was made from stay merged, so the Shelf never brings it back.
	const at = trustedISO();
	state.deleted = { ...state.deleted, [id]: at, ...Object.fromEntries((gone?.from || []).map((b) => [`box-${b}`, at])) };
	await save();
	await db.setSetting("deleted", state.deleted);
}

/** The suggestions waiting now (models/index-rules.js: suggestIndexes). */
export function waitingSuggestions() {
	return suggestIndexes({ notes: state.notes, boxes: state.boxes, indexes: state.indexes, dismissed: state.indexDismissed });
}

/** "Not now" on a suggestion, kept on every device. */
export async function dismissSuggestion(key) {
	state.indexDismissed = { ...state.indexDismissed, [key]: new Date().toISOString() };
	await db.setSetting("indexDismissed", state.indexDismissed);
}

/**
 * The Smart Indexer's pass over every Index a person approved and set to
 * follow its topic. Returns how many cards it added.
 */
export async function runSmartIndexer(now = new Date().toISOString()) {
	let added = 0;
	const next = state.indexes.map((x) => {
		const y = smartIndex(x, state.notes, state.boxes, now);
		added += y.entries.length - x.entries.length;
		return y;
	});
	if (!added) return 0;
	state.indexes = next;
	await save();
	return added;
}

/**
 * Shelves not yet merged into the Index become Indexes (models/index-rules.js:
 * shelvesToIndexes). Resolves { made, joined }; a join is remembered on this
 * device so the Index page can say so once.
 */
export async function mergeShelves(now = new Date().toISOString()) {
	const { changed, made, joined } = shelvesToIndexes({ boxes: state.boxes, indexes: state.indexes, notes: state.notes, now, deleted: state.deleted || {} });
	if (!changed.length) return { made: 0, joined: 0 };
	const ids = new Set(changed.map((x) => x.id));
	state.indexes = sortIndexes([...state.indexes.filter((x) => !ids.has(x.id)), ...changed]);
	await save();
	if (joined) {
		try {
			localStorage.setItem(JOINED_KEY, String(Number(localStorage.getItem(JOINED_KEY) || 0) + joined));
		} catch (_) {
			/* the note is only a courtesy */
		}
	}
	return { made, joined };
}

/** The one-time note "N shelves were joined with Index entries", while it waits. */
export const JOINED_KEY = "sy-shelves-joined";

/** Indexes from Drive: merged per Index, as boxes are. */
export async function mergeIndexes(incoming, deleted) {
	const { list, changed, stale } = mergeIndexLists(state.indexes, normalizeIndexes(incoming), deleted);
	state.indexes = list;
	if (changed) await save();
	return { changed, stale };
}

export { normalizeIndexes };
