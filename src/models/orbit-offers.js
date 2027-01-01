// What Orbit can do besides talk. Its answer may name things to do ("offers"); nothing it
// names changes a card until the person taps the button, since words in a saved page could
// talk it into one. Looking for cards is the one thing done at once: it only reads, here on
// the device. No DOM, tested. Carrying one out: controllers/orbit/offers.js.
import { cleanBackOn } from "./come-back.js";
import { withoutPrivateTags } from "./private-cards.js";

export const MAX_FOUND = 21; // cards in one list
export const MAX_GATHER = 100; // cards found for one Index
const MAX_OFFERS = 4; // in one answer

const str = (v, max) => (typeof v === "string" ? v.slice(0, max).trim() : "");
const line = (v, max) => str(v, max * 2).replace(/\s+/g, " ").slice(0, max).trim();
const tagsOf = (v) => withoutPrivateTags([...new Set(line(v, 300).split(",").map((t) => t.replace(/^[#\s]+/, "").toLowerCase().trim()).filter((t) => t && t.length <= 40))]).slice(0, 8);

// What each uses, and needs to make sense. `cards`: how many it is for.
const KINDS = {
	find: { cards: 0, uses: ["words"], ok: (o) => !!o.words },
	near: { cards: 1, uses: [] },
	lost: { cards: 0, uses: [] },
	gather: { cards: 0, uses: ["title", "words"], ok: (o) => !!(o.title && o.words) },
	create: { cards: 0, uses: ["title", "text"], ok: (o) => !!(o.title || o.text) },
	write: { cards: 1, uses: ["text"], ok: (o) => !!o.text },
	rename: { cards: 1, uses: ["title"], ok: (o) => !!o.title },
	tag: { cards: 7, uses: ["tags"], ok: (o) => !!o.tags.length },
	index: { cards: 7, uses: ["title"], ok: (o) => !!o.title },
	pin: { cards: 1, uses: [] },
	back: { cards: 7, uses: ["day"], ok: (o) => !!o.day },
	summary: { cards: 1, uses: [] },
	delete: { cards: 7, uses: [] },
};
export const OFFER_KINDS = Object.keys(KINDS);

function shaped(raw, cards) {
	const kind = KINDS[raw?.do];
	if (!kind) return null;
	const o = {
		do: raw.do,
		cards: kind.cards ? [...new Set(cards)].slice(0, kind.cards) : [],
		title: line(raw.title, (raw.do === "index" || raw.do === "gather") ? 60 : 200),
		text: str(raw.text, 6000),
		words: line(raw.words, 120),
		tags: raw.do === "tag" ? (Array.isArray(raw.tags) ? tagsOf(raw.tags.join(",")) : tagsOf(raw.words)) : [],
		day: raw.do === "back" ? cleanBackOn(raw.day || raw.words) : "",
	};
	if ((kind.cards && !o.cards.length) || (kind.ok && !kind.ok(o))) return null;
	// Only what it uses is kept: the chats are backed up.
	return Object.fromEntries(Object.entries(o).filter(([k, v]) => v.length && (k === "do" || k === "cards" || kind.uses.includes(k))));
}

/** The server's list ({ do, cards: [1, 2], title, text, words }) as offers; `ids` are the cards sent, in their order. */
export function offersFrom(list, ids, uid) {
	return (Array.isArray(list) ? list : [])
		.slice(0, MAX_OFFERS)
		.map((raw) => shaped(raw, (Array.isArray(raw?.cards) ? raw.cards : []).map((i) => ids[i - 1]).filter(Boolean)))
		.filter(Boolean)
		.map((o) => ({ id: uid(), ...o }));
}

/** Where each found card would fit: { card ID: Index ID }. */
const cleanHomes = (homes, found) => Object.fromEntries(Object.entries(homes).filter(([id, index]) => found.includes(id) && typeof index === "string" && index));

/** Offers as kept in a chat: { id, do, cards?, title?, text?, words?, tags?, day?, found?, homes?, done? }. */
export function cleanOffers(list) {
	return (Array.isArray(list) ? list : [])
		.slice(0, MAX_OFFERS)
		.map((raw) => {
			const ids = (v, max) => (Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && x).slice(0, max);
			const o = raw && typeof raw.id === "string" && shaped(raw, ids(raw.cards, 7));
			if (!o) return null;
			const found = Array.isArray(raw.found) ? ids(raw.found, o.do === "gather" ? MAX_GATHER : MAX_FOUND) : null;
			return { id: raw.id, ...o, ...(found ? { found } : {}), ...(found && raw.homes && typeof raw.homes === "object" ? { homes: cleanHomes(raw.homes, found) } : {}), ...(typeof raw.done === "string" && raw.done ? { done: raw.done.slice(0, 60) } : {}) };
		})
		.filter(Boolean);
}

/**
 * The cards for a search Orbit asked for: what the whole phrase finds first, then the
 * cards with most of its words. `search(words)` is models/search.js over the cards it may see.
 */
export function findCards(words, search, max = MAX_FOUND) {
	const first = search(words);
	const each = [...new Set(words.toLowerCase().match(/[\p{L}\p{N}:_-]{3,}/gu) || [])];
	if (first.length >= 3 || each.length < 2) return first.slice(0, max);
	const score = new Map();
	for (const w of each) for (const n of search(w)) score.set(n, (score.get(n) || 0) + 1);
	const best = Math.max(0, ...score.values());
	// Half the words at least, or one common word would bring in everything.
	const more = [...score].filter(([, s]) => s >= Math.max(1, Math.min(best, Math.ceil(each.length / 2)))).sort((a, b) => b[1] - a[1]).map(([n]) => n);
	return [...new Set([...first, ...more])].slice(0, max);
}
