// Boxes: how cards were kept together before Indexes. Nothing in the app makes
// or shows one any more. They stay in storage and in the backup, because an
// old device, an old backup or the API can still bring one in, and then it
// becomes an Index (models/index-rules.js: shelvesToIndexes). A canvas made
// back then still draws the boxes on it (views/canvas/box-face.js). A box is
//   { id, name, cards: [noteId, …] (newest added first), createdAt, updatedAt,
//     tag?, skip?, pinnedAt? }
// One with a `tag` also holds every card with that tag, but the ones in `skip`.
// Boxes are kept in settings ("boxes"), go into the backup with the notes and
// merge the same way: the most recent change to a box wins, and a deleted
// box leaves a tombstone in state.deleted so an older copy can't bring it back.
import { db } from "./db.js";
import { cleanTag } from "./tags.js";
import { state } from "./state.js";

const MAX_BOX_NAME = 40;

function cleanBoxName(name) {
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

/** Whether a box holds a card: put there by hand, or by the box's own tag. */
export function boxHolds(b, n) {
	if ((b.cards || []).includes(n.id)) return true;
	return !!b.tag && !(b.skip || []).includes(n.id) && (n.tags || []).includes(b.tag);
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

function saveBoxes() {
	return db.setSetting("boxes", state.boxes);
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
