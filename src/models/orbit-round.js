// Same Orbit's rules: which cards a round shows, and where each one goes. A round
// is a plain object, never changed in place, so Undo only keeps the one before.
//   { cards: [noteId], groups: [{ key, shape, index?, name, cards: [noteId] }], later: [noteId] }
// Pure: no storage, no DOM. controllers/same-orbit.js runs it.
import { SHAPES } from "../config/orbit-shapes.js";
import { shownCards } from "./private-cards.js";

/** Cards in a round: small enough to finish in a couple of minutes. */
export const ROUND_SIZE = 10;
/** Indexes a round offers beside the shapes made in it. */
export const OFFERED = 4;

/** Cards in no Index: "rogues", newest first. Private cards and notes on cards are left out. */
export function rogues(notes, indexes) {
	const home = new Set(indexes.flatMap((x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id)));
	return shownCards(notes).filter((n) => !home.has(n.id)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

const nearOf = (rowOf, id) => rowOf(id)?.all || [];

/**
 * The cards of a round. It starts from the newest card that wasn't put off, then
 * takes the ones Same Space finds closest to those picked, so shapes get company.
 * With nothing close, the next newest. Cards put off before (`later`: id -> when) come last.
 */
export function pickRound(cards, rowOf = () => null, { later = {}, size = ROUND_SIZE } = {}) {
	const fresh = cards.filter((n) => !later[n.id]).map((n) => n.id);
	const waited = cards.filter((n) => later[n.id]).sort((a, b) => (later[a.id] < later[b.id] ? -1 : 1)).map((n) => n.id);
	const left = new Set(fresh);
	const picked = [];
	const score = new Map();
	const take = (id) => {
		picked.push(id);
		left.delete(id);
		score.delete(id);
		for (const e of nearOf(rowOf, id)) if (left.has(e.to)) score.set(e.to, Math.max(score.get(e.to) || 0, e.s));
	};
	while (picked.length < size && left.size) {
		const best = [...score].sort((a, b) => b[1] - a[1])[0];
		take(best ? best[0] : left.values().next().value);
	}
	return [...picked, ...waited.slice(0, size - picked.length)];
}

/** The Indexes most linked to a round's cards, by Same Space; pinned and newest ones fill what is left. */
export function likelyIndexes(cards, indexes, rowOf = () => null, max = OFFERED) {
	const homes = new Map();
	for (const x of indexes) for (const e of x.entries) if (e.kind === "note") (homes.get(e.id) || homes.set(e.id, []).get(e.id)).push(x.id);
	const score = new Map();
	for (const id of cards) for (const e of nearOf(rowOf, id)) for (const home of homes.get(e.to) || []) score.set(home, (score.get(home) || 0) + e.s);
	const rank = (a, b) => (score.get(b.id) || 0) - (score.get(a.id) || 0) || Number(!!b.pinnedAt) - Number(!!a.pinnedAt) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);
	return [...indexes].sort(rank).slice(0, max);
}

export const startRound = (cards) => ({ cards, groups: [], later: [] });

const placedIn = (round) => new Set([...round.later, ...round.groups.flatMap((g) => g.cards)]);

/** The card to place now, or "" when the round is done. */
export function nextCard(round) {
	const placed = placedIn(round);
	return round.cards.find((id) => !placed.has(id)) || "";
}

/** How far the round is: { done, all }. */
export const progress = (round) => ({ done: placedIn(round).size, all: round.cards.length });

/** Shapes nobody wears in this round; all of them once they run out. */
export function freeShapes(round, taken = []) {
	const used = new Set([...taken, ...round.groups.map((g) => g.shape)]);
	const free = SHAPES.filter((s) => !used.has(s.id));
	return free.length ? free : SHAPES;
}

/** Puts the card in a shape: one of this round (`key`), an Index (`index`), or a new shape. */
export function place(round, id, { key = "", index = null, shape = "" }) {
	const at = round.groups.findIndex((g) => (key ? g.key === key : index && g.index === index.id));
	if (at >= 0) return { ...round, groups: round.groups.map((g, i) => (i === at ? { ...g, cards: [...g.cards, id] } : g)) };
	if (key) return round;
	const group = index ? { key: `index:${index.id}`, shape, index: index.id, name: index.name, cards: [id] } : { key: `new:${id}`, shape, name: "", cards: [id] };
	return { ...round, groups: [...round.groups, group] };
}

export const putOff = (round, id) => ({ ...round, later: [...round.later, id] });
export const nameGroup = (round, key, name) => ({ ...round, groups: round.groups.map((g) => (g.key === key ? { ...g, name } : g)) });

/**
 * A round read back, or after a sync: cards that are gone, or found a home
 * elsewhere, leave it, and shapes left empty with them. An Index deleted since
 * leaves its shape as a new one with its name. The same object when nothing changed.
 */
export function cleanRound(round, open, indexIds) {
	if (!round || !Array.isArray(round.cards) || !Array.isArray(round.groups) || !Array.isArray(round.later)) return null;
	const stays = (id) => open.has(id);
	const lost = (g) => g.index && !indexIds.has(g.index);
	if (round.cards.every(stays) && !round.groups.some(lost)) return round;
	const groups = round.groups.map((g) => {
		const { index, ...rest } = g;
		return { ...rest, ...(index && indexIds.has(index) ? { index } : {}), cards: g.cards.filter(stays) };
	}).filter((g) => g.cards.length);
	return { cards: round.cards.filter(stays), groups, later: round.later.filter(stays) };
}
