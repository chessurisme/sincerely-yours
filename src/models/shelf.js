// The shelf: named boxes that hold cards. A box is
//   { id, name, cards: [noteId, …] (newest added first), createdAt, updatedAt,
//     tag?, skip? }
// A box with a `tag` is a smart one: every card that has that tag is in it
// without being put there, now and from then on. Those cards aren't kept in
// `cards` (a card tagged on another device is in the box the moment it
// syncs, with nothing to merge); `skip` holds the tagged cards taken out by hand.
// Boxes are kept in settings ("boxes"), go into the backup with the notes and
// merge the same way: the most recent change to a box wins, and a deleted
// box leaves a tombstone in state.deleted so an older copy can't bring it back.
import { trustedISO } from "./clock.js";
import { db, uid } from "./db.js";
import { boxHolds, matches, notesMatching, parseQuery } from "./search.js";
import { cleanTag } from "./tags.js";
import { state } from "./state.js";

export const MAX_BOX_NAME = 40;

export function cleanBoxName(name) {
	return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_BOX_NAME) : "";
}

/** Boxes from a backup or an older save: only well-formed ones, cleaned up. */
export function normalizeBoxes(list) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const b of list) {
		if (!b || typeof b.id !== "string" || typeof b.createdAt !== "string") continue;
		const name = cleanBoxName(b.name);
		if (!name) continue;
		const cards = Array.isArray(b.cards) ? [...new Set(b.cards.filter((id) => typeof id === "string"))] : [];
		const tag = cleanTag(b.tag);
		const skip = tag && Array.isArray(b.skip) ? [...new Set(b.skip.filter((id) => typeof id === "string"))] : [];
		out.push({
			id: b.id,
			name,
			cards,
			createdAt: b.createdAt,
			updatedAt: typeof b.updatedAt === "string" ? b.updatedAt : b.createdAt,
			// Pinned to the front of the shelf, and when.
			...(typeof b.pinnedAt === "string" && b.pinnedAt ? { pinnedAt: b.pinnedAt } : {}),
			// A smart box: cards with this tag are in it on their own (and the ones taken out by hand).
			...(tag ? { tag } : {}),
			...(skip.length ? { skip } : {}),
		});
	}
	return out;
}

/** Newest box first. */
function sortBoxes(list) {
	return list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function findBox(id) {
	return state.boxes.find((b) => b.id === id) || null;
}

/** Another box already has this name (case does not matter). */
export function boxNameTaken(name, exceptId = "") {
	const key = cleanBoxName(name).toLowerCase();
	return state.boxes.some((b) => b.id !== exceptId && b.name.toLowerCase() === key);
}

// How the shelf is sorted (state.shelfSort): pinned boxes always come first.
export const SHELF_SORTS = { newest: "Newest", name: "Name", recent: "Last changed" };

/** The boxes in the shelf's order: pinned first (newest pin first), then by `sort`. */
export function orderBoxes(list, sort = state.shelfSort) {
	const by =
		sort === "name"
			? (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
			: sort === "recent"
				? (a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)
				: (a, b) => (a.createdAt < b.createdAt ? 1 : -1);
	return [...list].sort((a, b) => {
		if (!!a.pinnedAt !== !!b.pinnedAt) return a.pinnedAt ? -1 : 1;
		if (a.pinnedAt && b.pinnedAt && a.pinnedAt !== b.pinnedAt) return a.pinnedAt < b.pinnedAt ? 1 : -1;
		return by(a, b);
	});
}

/**
 * The boxes the search finds, in the shelf's order: by name, or by the cards
 * inside them. Each as { box, found } — found: how many of its cards match,
 * when it's found by its cards rather than its name (0 otherwise).
 */
export function boxesMatching(typed) {
	const q = typed.trim().toLowerCase();
	const boxes = orderBoxes(state.boxes);
	if (!q) return boxes.map((box) => ({ box, found: 0 }));
	// The cards in a box are found by the Cards search's own rules (models/search.js):
	// the same words, `type:`, `#tag` and the rest, read once, not once a card.
	const query = parseQuery(typed);
	const look = (forgive) => {
		const out = [];
		for (const box of boxes) {
			if (box.name.toLowerCase().includes(q)) out.push({ box, found: 0 });
			else {
				const notes = boxNotes(box);
				const found = (forgive ? notesMatching(notes, query, state.notes) : notes.filter((n) => matches(n, query))).length;
				if (found) out.push({ box, found });
			}
		}
		return out;
	};
	// As there, a spelling slip is forgiven only when nothing matches as typed.
	const exact = look(false);
	return exact.length ? exact : look(true);
}

/** Pins the box to the front of the shelf, or takes it off. Returns whether it's pinned now. */
export async function togglePinBox(box) {
	const now = new Date().toISOString();
	const { pinnedAt, ...rest } = box;
	await putBox(pinnedAt ? { ...rest, updatedAt: now } : { ...rest, pinnedAt: now, updatedAt: now });
	return !pinnedAt;
}

/** Gives a pinned box a new pin time (models/board.js: pinTimeBetween), which moves it among the pinned. */
export async function setBoxPinTime(id, pinnedAt) {
	const box = findBox(id);
	if (!box || !box.pinnedAt) return;
	await putBox({ ...box, pinnedAt, updatedAt: new Date().toISOString() });
}

/**
 * The notes in a box that still exist: the ones put there, in the box's
 * order, then (a smart box) every other card with its tag, newest first.
 */
// The cards by id, made once for each state.notes (a new array on every change), not once a box.
const byIdOf = new WeakMap();
function notesById() {
	let byId = byIdOf.get(state.notes);
	if (!byId) byIdOf.set(state.notes, (byId = new Map(state.notes.map((n) => [n.id, n]))));
	return byId;
}

export function boxNotes(box) {
	const byId = notesById();
	const put = box.cards.map((id) => byId.get(id)).filter(Boolean);
	if (!box.tag) return put;
	const there = new Set(box.cards);
	return [...put, ...state.notes.filter((n) => !there.has(n.id) && boxHolds(box, n))];
}

export function boxesWith(noteId) {
	const note = state.notes.find((n) => n.id === noteId);
	return state.boxes.filter((b) => (note ? boxHolds(b, note) : b.cards.includes(noteId)));
}

/** Whether a card is in a box only because of the box's tag. */
export function inBoxByTag(box, note) {
	return !!box.tag && !!note && !box.cards.includes(note.id) && boxHolds(box, note);
}

function saveBoxes() {
	return db.setSetting("boxes", state.boxes);
}

function putBox(box) {
	state.boxes = sortBoxes([...state.boxes.filter((b) => b.id !== box.id), box]);
	return saveBoxes();
}

/** A new box. With `tag`, a smart one: cards with that tag are in it on their own. */
export async function createBox(name, { tag = "", cards = [] } = {}) {
	const now = new Date().toISOString();
	const smart = cleanTag(tag);
	const box = { id: uid(), name: cleanBoxName(name), cards: [...new Set(cards)], createdAt: now, updatedAt: now, ...(smart ? { tag: smart } : {}) };
	await putBox(box);
	return box;
}

export function renameBox(box, name) {
	return putBox({ ...box, name: cleanBoxName(name), updatedAt: new Date().toISOString() });
}

/** Sets the tag a box fills itself by ("" makes it a plain box again). */
export function setBoxTag(box, tag) {
	const { tag: _old, skip: _skip, ...rest } = box;
	const smart = cleanTag(tag);
	return putBox({ ...rest, ...(smart ? { tag: smart } : {}), updatedAt: new Date().toISOString() });
}

export async function deleteBox(box) {
	state.boxes = state.boxes.filter((b) => b.id !== box.id);
	state.deleted = { ...state.deleted, [box.id]: trustedISO() };
	await saveBoxes();
	await db.setSetting("deleted", state.deleted);
}

/** Puts every card of `noteIds` in the box (those already there stay); returns how many went in. */
export async function addCards(box, noteIds) {
	const fresh = noteIds.filter((id) => !box.cards.includes(id));
	if (!fresh.length) return 0;
	const { skip = [], ...rest } = box;
	const left = skip.filter((id) => !fresh.includes(id));
	await putBox({ ...rest, ...(left.length ? { skip: left } : {}), cards: [...fresh, ...box.cards], updatedAt: new Date().toISOString() });
	return fresh.length;
}

/** Puts the card in the box, or takes it out; returns whether it's in now. */
export async function toggleCard(box, noteId) {
	const note = state.notes.find((n) => n.id === noteId);
	const has = note ? boxHolds(box, note) : box.cards.includes(noteId);
	const { skip = [], ...rest } = box;
	const tagged = !!box.tag && !!note && (note.tags || []).includes(box.tag);
	// Taken out: off the list, and (a smart box's tagged card) marked to stay out. Put in: the other way.
	const cards = has ? box.cards.filter((id) => id !== noteId) : tagged ? box.cards : [noteId, ...box.cards];
	const left = has ? (tagged ? [...new Set([...skip, noteId])] : skip) : skip.filter((id) => id !== noteId);
	await putBox({ ...rest, ...(left.length ? { skip: left } : {}), cards, updatedAt: new Date().toISOString() });
	return !has;
}

/**
 * Merges boxes from Drive or an import into this device's, per box: the newer
 * updatedAt wins, and a tombstone newer than a box's last change removes it.
 * Returns how many boxes changed here and whether `incoming` lacks anything
 * this device has (so the caller knows to upload).
 */
export async function mergeBoxes(incoming, deleted) {
	const isDead = (b) => !!deleted[b.id] && deleted[b.id] >= b.updatedAt;
	const byId = new Map(state.boxes.map((b) => [b.id, b]));
	const incomingById = new Map(incoming.map((b) => [b.id, b]));
	let changed = 0;
	for (const b of incoming) {
		if (isDead(b)) continue;
		const cur = byId.get(b.id);
		if (!cur || b.updatedAt > cur.updatedAt) {
			byId.set(b.id, b);
			changed++;
		}
	}
	for (const b of byId.values()) {
		if (isDead(b)) {
			byId.delete(b.id);
			changed++;
		}
	}
	const stale = [...byId.values()].some((b) => {
		const r = incomingById.get(b.id);
		return !r || b.updatedAt > r.updatedAt;
	});
	state.boxes = sortBoxes([...byId.values()]);
	if (changed) await saveBoxes();
	return { changed, stale };
}
