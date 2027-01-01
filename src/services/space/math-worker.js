// Same Space's math, in a small worker of its own (no AI in it): which cards
// are nearest each card. It keeps every card's numbers in memory (read once
// from IndexedDB, "space-vectors") and the facts the page sends it (tags,
// boxes, links, days), and compares a card to every other: plain sums, a few
// milliseconds even for 10,000 cards.
//
// Messages in: { id, op, ... }. Out: { id, ok, result } or { id, ok: false, error }.
import { SPACE_KEPT, SPACE_MATCH_MIN, SPACE_WEIGHTS } from "../../config/constants.js";
import { db } from "../../models/db.js";
import { cosine, entry, lookScore, meaningScore, neighborsOf, NONE, relationshipScore, surprisesOf, tagWeights, threadParts, topEntries } from "../../models/space-score.js";

// short ID -> { id, t, l, pic, c } (numbers) merged with { tags, boxes, links, day, isPicture } (facts)
const cards = new Map();
let weights = new Map(); // tag -> rarity
let loaded = null;

function load() {
	if (!loaded)
		loaded = db.allRows("space-vectors").then((rows) => {
			for (const r of rows) cards.set(r.id, { ...(cards.get(r.id) || {}), id: r.id, t: r.t || null, l: r.l || null, pic: !!r.pic, c: r.c || null });
		});
	return loaded;
}

/**
 * The card's lists, and the entries it earns on others' lists (`thresholds`: their
 * weakest). A list it is on already (`holders`) gets its score whatever it is now.
 */
function refreshOne(a, thresholds, holders, withOffers) {
	const all = [];
	const pictures = [];
	const offers = [];
	for (const b of cards.values()) {
		if (b === a || !b.t || b.gone) continue;
		const parts = threadParts(a, b, weights);
		const e = entry(b.id, parts, SPACE_WEIGHTS);
		const close = e.s >= SPACE_MATCH_MIN;
		const holds = withOffers && holders.has(b.id);
		if (!close && !holds) continue;
		if (close) all.push(e);
		if (close && a.isPicture && b.isPicture) pictures.push(e);
		if (!withOffers) continue;
		const back = entry(a.id, parts, SPACE_WEIGHTS);
		const th = thresholds[b.id];
		if (!th) continue;
		if (holds || back.s > th[0]) offers.push({ id: b.id, e: back, images: false });
		if (a.isPicture && b.isPicture && (holds || back.s > th[1])) offers.push({ id: b.id, e: back, images: true });
	}
	return { lists: { id: a.id, all: topEntries(all, SPACE_KEPT), images: a.isPicture ? topEntries(pictures, SPACE_KEPT) : undefined }, offers };
}

const OPS = {
	async init() {
		await load();
		return cards.size;
	},
	/** The facts about every card: [{ id, kind, tags, boxes, links, day, isPicture, mood }]. */
	async facts({ list }) {
		await load();
		const here = new Set();
		for (const f of list) {
			here.add(f.id);
			cards.set(f.id, { ...(cards.get(f.id) || { id: f.id, t: null, l: null, pic: false, c: null }), ...f, gone: false });
		}
		for (const c of cards.values()) if (!here.has(c.id)) c.gone = true;
		weights = tagWeights(list);
		return true;
	},
	/** New numbers for cards, just placed (already written to IndexedDB). */
	async vectors({ rows }) {
		await load();
		for (const r of rows) cards.set(r.id, { ...(cards.get(r.id) || {}), id: r.id, t: r.t || null, l: r.l || null, pic: !!r.pic, c: r.c || null });
		return true;
	},
	async forget({ ids }) {
		for (const id of ids) cards.delete(id);
		return true;
	},
	/** Lists for `ids`, and (with `offers`) the entries they earn on other cards' lists. */
	async refresh({ ids, thresholds = {}, holders = {}, offers = true }) {
		await load();
		const lists = [];
		const out = [];
		for (const id of ids) {
			const a = cards.get(id);
			if (!a || !a.t || a.gone) continue;
			const r = refreshOne(a, thresholds, new Set(holders[id]), offers);
			lists.push(r.lists);
			out.push(...r.offers);
		}
		return { lists, offers: out };
	},
	/** Closeness between each pair of `ids` (0-1), for the constellation map. */
	async pairs({ ids, weights: mix = SPACE_WEIGHTS }) {
		await load();
		const list = ids.map((id) => cards.get(id)).filter((c) => c && c.t);
		const scores = list.map((a) => list.map((b) => (a === b ? 1 : relationshipScore(threadParts(a, b, weights), mix))));
		return { ids: list.map((c) => c.id), scores };
	},
	/** A different lens searches every placed card, beyond the saved mixed shortlist. */
	async neighbors({ from, mix = SPACE_WEIGHTS, picturesOnly = false, types = null }) {
		await load();
		return neighborsOf(cards.get(from), cards.values(), weights, { mix, picturesOnly, types });
	},
	/** The same, and a few surprises from the cards it leaves out. */
	async around({ from, mix = SPACE_WEIGHTS, picturesOnly = false, types = null }) {
		await load();
		const a = cards.get(from);
		const near = neighborsOf(a, cards.values(), weights, { mix, picturesOnly, types });
		return near && { near, surprises: picturesOnly || types ? [] : surprisesOf(a, cards.values(), weights, { skip: near.map((e) => e.to) }) };
	},
	/**
	 * Cards that fit some words ("rainy window, warm light"): pictures by how
	 * they look beside the words (`look`), other cards by what they're about
	 * (`meaning`). The best `count`, closest first.
	 */
	async vibe({ meaning, look, count = 48, picturesOnly = false }) {
		await load();
		const found = [];
		for (const c of cards.values()) {
			if (c.gone) continue;
			let s = NONE;
			if (look && c.l && c.pic) s = lookScore(cosine(look, c.l), true, false);
			else if (!picturesOnly && meaning && c.t) s = meaningScore(cosine(meaning, c.t)) * 0.9;
			if (s !== NONE && s > 0) found.push({ to: c.id, s: Math.round(s * 100) });
		}
		return found.sort((a, b) => b.s - a.s).slice(0, count);
	},
};

self.onmessage = async (e) => {
	const { id, op, ...args } = e.data || {};
	try {
		postMessage({ id, ok: true, result: await OPS[op](args) });
	} catch (err) {
		postMessage({ id, ok: false, error: String((err && err.message) || err) });
	}
};
