// The person's Indexes, kept in settings ("indexes") and sent up with the
// backup beside the boxes (models/backup.js, models/merge.js). The rules are
// in models/index-rules.js, and how two devices' copies are made one in
// models/index-merge.js; this keeps them in state and on the device.
// Dismissed suggestions are a synced setting ("indexDismissed": { key: when }),
// so a "no thanks" on one device holds on every device.
import { trustedISO } from "./clock.js";
import { db, uid } from "./db.js";
import { foldTwins, mergeIndexLists, stampIndex, touchedAt } from "./index-merge.js";
import { addEntry, cardsInOrder, cleanIndexName, cleanSpot, makeIndex, MAX_INDEX_NAME, moveEntry, normalizeIndexes, removeEntry, setSort, shelvesToIndexes, smartIndex, sortIndexes, suggestIndexes, togglePinned } from "./index-rules.js";
import { TYPE_LABEL } from "./card-types.js";
import { cardType } from "./note.js";
import { shortName } from "./on-this-day.js";
import { withoutPrivate } from "./private-cards.js";
import { state } from "./state.js";

export function findIndex(id) {
	return state.indexes.find((x) => x.id === id) || null;
}

function save() {
	return db.setSetting("indexes", state.indexes);
}

async function put(changed) {
	const index = stampIndex(findIndex(changed.id), changed);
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
	const back = last.before.map((x) => stampIndex(findIndex(x.id), { ...x, updatedAt: now }, now));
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

/** The cards an Index shows, its sections' too, in its page's order; private ones left out while they are hidden. */
export function indexNotes(id) {
	const notes = new Map(withoutPrivate(state.notes).map((n) => [n.id, n]));
	const indexes = new Map(state.indexes.map((x) => [x.id, x]));
	return cardsInOrder(indexes.get(id), notes, indexes, entryFacts());
}

/** An Index name nobody has yet: the name itself, or with a number after it. */
export function freeIndexName(name, indexes = state.indexes) {
	const base = cleanIndexName(name) || "Index";
	const taken = new Set(indexes.map((x) => x.name.toLowerCase()));
	for (let i = 1; ; i++) {
		const tail = i === 1 ? "" : ` ${i}`;
		const next = base.slice(0, MAX_INDEX_NAME - tail.length) + tail;
		if (!taken.has(next.toLowerCase())) return next;
	}
}

/** Keeps where a person put an Index in the sky (the Orbits view). */
export const placeIndex = (id, { x, y }) => changeIndex(id, (index) => ({ ...index, spot: cleanSpot({ x, y, at: new Date().toISOString() }) }));

/**
 * Saves a round of Same Orbit (models/orbit-round.js) in one write: each new shape
 * becomes an Index, and cards put with an Index join it. A shape with no name yet is
 * called after its shape until the person names it.
 * Returns { made: [id], added: [{ id, noteId }], cards }.
 */
export async function saveRound(groups, now = new Date().toISOString()) {
	const made = [];
	const added = [];
	let list = state.indexes;
	const swap = (index) => (list = sortIndexes([...list.filter((x) => x.id !== index.id), index]));
	for (const g of groups) {
		if (!g.cards.length) continue;
		const index = g.index && list.find((x) => x.id === g.index);
		if (!index) {
			const fresh = makeIndex({ id: uid(), name: freeIndexName(g.name || `Unnamed ${g.shape}`, list), shape: g.shape, noteIds: g.cards, now });
			made.push(fresh.id);
			swap(fresh);
			continue;
		}
		let next = index;
		for (const noteId of g.cards) {
			const grown = addEntry(next, "note", noteId, now);
			if (grown !== next) added.push({ id: index.id, noteId });
			next = grown;
		}
		if (next !== index) swap(stampIndex(index, next, now));
	}
	await db.setSetting("indexes", list);
	state.indexes = list;
	return { made, added, cards: groups.reduce((n, g) => n + g.cards.length, 0) };
}

/** Takes a saved round back: its new Indexes go, and its cards leave the ones they joined. */
export async function undoRound({ made, added }) {
	for (const { id, noteId } of added) await removeFromIndex(id, "note", noteId);
	for (const id of made) await deleteIndex(id);
}

/**
 * Deletes the Index alone: never a card. Other Indexes that point to it keep the
 * pointer, unseen: if another device changed it later it comes back, and
 * then it comes back in its place instead of loose at the top.
 */
export async function deleteIndex(id) {
	const gone = findIndex(id);
	state.indexes = state.indexes.filter((x) => x.id !== id);
	// The boxes it was made from stay merged, so an old shelf never brings it back.
	// Never earlier than its own last change, or a clock running ahead would undo the delete.
	const at = [trustedISO(), gone ? touchedAt(gone) : ""].sort().pop();
	state.deleted = { ...state.deleted, [id]: at, ...Object.fromEntries((gone?.from || []).map((b) => [`box-${b}`, at])) };
	await save();
	await db.setSetting("deleted", state.deleted);
}

/** The suggestions waiting now (models/index-rules.js: suggestIndexes). */
export function waitingSuggestions() {
	return suggestIndexes({ notes: state.notes, indexes: state.indexes, dismissed: state.indexDismissed });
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
		const y = stampIndex(x, smartIndex(x, state.notes, state.boxes, now), now);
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
 * shelvesToIndexes), and any made twice go together (models/index-merge.js:
 * foldTwins). Resolves { made, joined, pinned }.
 */
export async function mergeShelves(now = new Date().toISOString()) {
	const merged = await mergeBoxesIn(now);
	const pinned = await carryPins(now);
	return { ...merged, pinned };
}

/**
 * A box pinned after its Index was made was still shown pinned as a box. Boxes
 * show nowhere now, so its pin goes to its Index, once: the box gives its pin up.
 */
async function carryPins(now) {
	const pinnedBoxes = state.boxes.filter((b) => b.pinnedAt);
	let carried = 0;
	for (const box of pinnedBoxes) {
		const index = state.indexes.find((x) => (x.from || []).includes(box.id));
		if (!index) continue;
		if (!index.pinnedAt) {
			await put({ ...togglePinned(index, now), pinnedAt: box.pinnedAt });
			carried++;
		}
		const { pinnedAt: _p, ...rest } = box;
		state.boxes = state.boxes.map((b) => (b === box ? { ...rest, updatedAt: now } : b));
	}
	if (pinnedBoxes.length) await db.setSetting("boxes", state.boxes);
	return carried;
}

async function mergeBoxesIn(now) {
	const { changed, made, joined } = shelvesToIndexes({ boxes: state.boxes, indexes: state.indexes, notes: state.notes, now, deleted: state.deleted || {} });
	const ids = new Set(changed.map((x) => x.id));
	const all = [...state.indexes.filter((x) => !ids.has(x.id)), ...changed.map((x) => stampIndex(findIndex(x.id), x, now))];
	const { list, folded } = foldTwins(all);
	const twins = Object.keys(folded).length;
	if (!changed.length && !twins) return { made: 0, joined: 0 };
	state.indexes = sortIndexes(list);
	await save();
	await markFolded(folded);
	return { made, joined: joined + twins };
}

/** Keeps the delete markers of doubles put together, so no older copy brings one back. */
async function markFolded(folded) {
	const fresh = Object.entries(folded).filter(([id, at]) => at > (state.deleted[id] || ""));
	if (!fresh.length) return;
	state.deleted = { ...state.deleted, ...Object.fromEntries(fresh) };
	await db.setSetting("deleted", state.deleted);
}

/** Indexes from Drive: merged entry by entry (models/index-merge.js). */
export async function mergeIndexes(incoming, deleted) {
	const { list, changed, stale, folded } = mergeIndexLists(state.indexes, normalizeIndexes(incoming), deleted);
	if (changed) {
		state.indexes = list;
		await save();
	}
	await markFolded(folded);
	return { changed, stale: stale || Object.keys(folded).length > 0 };
}

export { normalizeIndexes };
