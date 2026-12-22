// Child cards: a card can hold other cards as its notes, one level deep. A
// child is a whole card of its own (its words, tags, links, Index entries)
// with `parentId`, the card it sits on, `childOrder`, its place among
// that card's notes, and `placedAt`, when either last changed (keepPlace). Children stay out of Cards, the side panel, the pins,
// Same Space and Surprise Me; the search finds them ("Note on Trip to Hawaii")
// and the reader lists them in its Cards tab.
//
// The rules, in one place (the app and the API both follow them):
// - one level only: a card that is a note can't hold notes, and a card that
//   holds notes can't go inside another ("This card has notes. Move them out first.");
// - a child whose card is gone (deleted, not synced yet) shows as a card of its own;
// - a child is private when its card is (models/private-cards.js).
// Pure rules, no storage or DOM.

export const HAS_NOTES = "This card has notes. Move them out first.";
export const IS_NOTE = "That card is a note on another card. Pick its card instead.";
export const SAME_CARD = "A card can't go inside itself.";

/** Whether a card sits on another card (its `parentId` is set). */
export const isChild = (n) => !!(n && typeof n.parentId === "string" && n.parentId);

// Cards by id, made once for each list (a new array on every change).
const maps = new WeakMap();
export function cardsById(notes) {
	let map = maps.get(notes);
	if (!map) {
		map = new Map(notes.map((n) => [n.id, n]));
		maps.set(notes, map);
	}
	return map;
}

// Each card's notes, in order, made once for each list.
const lists = new WeakMap();
function childLists(notes) {
	let out = lists.get(notes);
	if (!out) {
		out = new Map();
		const byId = cardsById(notes);
		for (const n of notes) if (isChild(n) && byId.has(n.parentId) && n.parentId !== n.id) (out.get(n.parentId) || out.set(n.parentId, []).get(n.parentId)).push(n);
		for (const list of out.values()) list.sort(byChildOrder);
		lists.set(notes, out);
	}
	return out;
}

/** Notes keep the order they were given; with none, the oldest first. */
export function byChildOrder(a, b) {
	const x = Number.isFinite(a.childOrder) ? a.childOrder : Infinity;
	const y = Number.isFinite(b.childOrder) ? b.childOrder : Infinity;
	if (x !== y) return x < y ? -1 : 1;
	return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;
}

/** The card `n` sits on, when it's here; null for a card of its own (or one whose card is gone). */
export function parentOf(notes, n) {
	if (!isChild(n) || n.parentId === n.id) return null;
	const p = cardsById(notes).get(n.parentId);
	// One level: a card on a card that is itself a note reads as a card of its own.
	return p && !isChild(p) ? p : null;
}

/** Whether `n` is a note shown on its card (its card is here). */
export const sitsOnCard = (notes, n) => !!parentOf(notes, n);

/** A card's notes, in their order. */
export function childrenOf(notes, id) {
	return childLists(notes).get(id) || [];
}

/** Whether a card holds notes. */
export const hasChildren = (notes, id) => childrenOf(notes, id).length > 0;

/** A note's number on its card, from 1 ("Card #2"); 0 when it isn't one. */
export function childNumber(notes, n) {
	const p = parentOf(notes, n);
	return p ? childrenOf(notes, p.id).findIndex((c) => c.id === n.id) + 1 : 0;
}

// The last list without its notes, by the list's identity.
let shown = { from: null, out: null };

/** `notes` without the ones sitting on a card (the same list when there are none). */
export function withoutChildren(notes) {
	if (shown.from === notes) return shown.out;
	const out = notes.some(isChild) ? notes.filter((n) => !sitsOnCard(notes, n)) : notes;
	shown = { from: notes, out };
	return out;
}

/**
 * Whether the card `id` may go inside `parentId`, among `notes`. Returns
 * { ok: true } or { ok: false, why } with words to show.
 */
export function canMoveInto(notes, id, parentId) {
	const byId = cardsById(notes);
	const card = byId.get(id);
	const parent = byId.get(parentId);
	if (!card || !parent) return { ok: false, why: "That card isn't here." };
	if (id === parentId) return { ok: false, why: SAME_CARD };
	if (isChild(parent) && byId.has(parent.parentId)) return { ok: false, why: IS_NOTE };
	if (hasChildren(notes, id)) return { ok: false, why: HAS_NOTES };
	return { ok: true };
}

/** Whether a copy of a card may go inside `parentId` (its own notes don't come along). */
export function canCopyInto(notes, parentId) {
	const byId = cardsById(notes);
	const parent = byId.get(parentId);
	if (!parent) return { ok: false, why: "That card isn't here." };
	if (isChild(parent) && byId.has(parent.parentId)) return { ok: false, why: IS_NOTE };
	return { ok: true };
}

/** The next place at the end of a card's notes. */
export function nextOrder(notes, parentId) {
	const list = childrenOf(notes, parentId);
	const last = list.length ? list[list.length - 1].childOrder : 0;
	return (Number.isFinite(last) ? last : list.length) + 1;
}

/** The card as a note on `parentId`, at the end of its notes. Check canMoveInto first. */
export function intoCard(notes, card, parentId, now) {
	return { ...card, parentId, childOrder: nextOrder(notes.filter((n) => n.id !== card.id), parentId), placedAt: now, updatedAt: now };
}

/** The card as a card of its own again. */
export function outOfCard(card, now) {
	const { parentId, childOrder, ...rest } = card;
	return { ...rest, placedAt: now, updatedAt: now };
}

/**
 * A copy of `card` as a note on `parentId`: a new id and the same words,
 * tags and files, but none of its pins, notes or history.
 */
export function copyIntoCard(notes, card, parentId, id, now) {
	const { pinnedAt, backOn: _b, versions, parentId: _p, childOrder: _o, ...rest } = card;
	return { ...rest, id, parentId, childOrder: nextOrder(notes, parentId), placedAt: now, createdAt: now, updatedAt: now };
}

/**
 * A card's notes after one is dragged to `to` (0 is the first place). Returns
 * only the notes whose place changed, with new `childOrder`s 1, 2, 3…
 */
export function reorderChildren(notes, parentId, id, to, now) {
	const list = childrenOf(notes, parentId).slice();
	const from = list.findIndex((c) => c.id === id);
	if (from < 0) return [];
	const [moved] = list.splice(from, 1);
	list.splice(Math.max(0, Math.min(to, list.length)), 0, moved);
	return list.map((c, i) => (c.childOrder === i + 1 ? null : { ...c, childOrder: i + 1, placedAt: now, updatedAt: now })).filter(Boolean);
}

// When a copy's place (its card and its order there) last changed. A note saved
// before `placedAt` existed was placed no later than its last change; a card
// of its own with no mark was never placed at all.
const placeTime = (n) => n.placedAt || (isChild(n) ? n.updatedAt || "" : "");
const samePlace = (a, b) => (a.parentId || "") === (b.parentId || "") && (a.childOrder ?? null) === (b.childOrder ?? null);

/**
 * `next`, the copy that won a sync or an import, with the place of `other`
 * when `other` was placed later. A card goes into or out of another card only
 * when someone moves it, so a newer copy from a device that never saw the move
 * (an edit, a tag, the AI filling it in) must not take the note off its card.
 * The result is newer than both by a millisecond, so it goes back up and every
 * device ends with the same copy. Returns `next` itself when nothing changes.
 */
export function keepPlace(next, other) {
	if (!next || !other || next === other || samePlace(next, other) || placeTime(other) <= placeTime(next)) return next;
	const { parentId: _p, childOrder: _o, placedAt: _t, ...rest } = next;
	const later = (next.updatedAt || "") > (other.updatedAt || "") ? next.updatedAt : other.updatedAt;
	return {
		...rest,
		...(isChild(other) ? { parentId: other.parentId, ...(Number.isFinite(other.childOrder) ? { childOrder: other.childOrder } : {}) } : {}),
		placedAt: placeTime(other),
		updatedAt: new Date(Date.parse(later) + 1).toISOString(),
	};
}

/** What a note says it is: "Trip to Hawaii - Card #1". */
export function childPlace(parentName, number) {
	return `${parentName} - Card #${number}`;
}
