// Same Space surprises read from the cache (models/space-cache.js), no AI:
//   - Nebulas: tight groups of cards that feel alike and aren't in an Index yet,
//     and a name for each.
//   - Lost star: once a day, an old card close to what was saved today.
import { SPACE_MIN_CARDS } from "../config/constants.js";
import { dayKey } from "../utils/dates.js";
import { cardEmotions } from "./feelings.js";
import { shortId } from "./note-links.js";
import { shortName } from "./on-this-day.js";
import { isPrivate } from "./private-cards.js";
import { noteByShort, rowFor } from "./space-cache.js";
import { NONE } from "./space-score.js";
import { state } from "./state.js";

// ---- Nebulas --------------------------------------------------------------------
//
// A nebula is a tight group: every card in it is close to at least half of
// the others, so one card can't pull in a chain of cards that have nothing to
// do with the rest (A like B, B like C, but A nothing like C). And two cards
// are only "alike" when they share what they're about or what they show, not
// just a week, a color or an Index.

const NEBULA_NEAR = 10; // two cards must each be in the other's 10 nearest free cards
const NEBULA_SCORE = 45; // and this close (most cards' 8th nearest is 20-57)
const NEBULA_TIGHT = 0.5; // a card joins when it's alike with this share of the group
const NEBULA_MIN = 5;
const NEBULA_MAX = 12;
// The threads that say two cards are alike in what they are (0-100, as in
// an entry's parts: meaning, look, tags, links). Color, Index and time only
// add to the score.
const MEANING = 0;
const LOOK = 1;
const TAGS = 3;
const LINKS = 5;
const strong = (p, min) => p !== NONE && p >= min;

/** Whether a list entry is alike enough in what the cards are about or show. */
export function alike(e) {
	if (e.s < NEBULA_SCORE) return false;
	const p = e.parts || [];
	return strong(p[MEANING], 50) || strong(p[LOOK], 50) || strong(p[TAGS], 50) || strong(p[LINKS], 100);
}

/**
 * Tight groups among `ids` (short IDs), from each card's list (`rowOf(id).all`).
 * Each group starts from the card with the most alike neighbours and takes,
 * one at a time, the card alike with most of the group (at least half of it).
 * Biggest first: [{ ids, score }], the most central card first.
 */
export function tightGroups(ids, rowOf) {
	const pool = new Set(ids);
	const near = new Map(); // short ID -> Map(other -> score)
	for (const id of ids) {
		const list = ((rowOf(id) || {}).all || []).filter((e) => e.to !== id && pool.has(e.to)).slice(0, NEBULA_NEAR);
		near.set(id, new Map(list.filter(alike).map((e) => [e.to, e.s])));
	}
	// Only neighbours both ways, scored by the two scores' mean.
	const links = new Map();
	for (const [a, m] of near) {
		const both = new Map();
		for (const [b, s] of m) if (near.get(b).has(a)) both.set(b, (s + near.get(b).get(a)) / 2);
		links.set(a, both);
	}
	const sum = (m) => [...m.values()].reduce((x, y) => x + y, 0);
	const seeds = ids.filter((id) => links.get(id).size >= NEBULA_MIN - 1).sort((a, b) => links.get(b).size - links.get(a).size || sum(links.get(b)) - sum(links.get(a)) || (a < b ? -1 : 1));
	const left = new Set(ids);
	const out = [];
	for (const seed of seeds) {
		if (!left.has(seed)) continue;
		const group = [seed];
		const inGroup = new Set(group);
		while (group.length < NEBULA_MAX) {
			let best = null;
			for (const g of group)
				for (const c of links.get(g).keys()) {
					if (inGroup.has(c) || !left.has(c)) continue;
					const to = group.filter((x) => links.get(c).has(x));
					const k = to.length;
					const s = to.reduce((t, x) => t + links.get(c).get(x), 0);
					if (!best || k > best.k || (k === best.k && s > best.s)) best = { c, k, s };
				}
			if (!best || best.k < Math.ceil(group.length * NEBULA_TIGHT)) break;
			group.push(best.c);
			inGroup.add(best.c);
		}
		if (group.length < NEBULA_MIN) continue;
		for (const id of group) left.delete(id);
		const scores = group.flatMap((a) => group.filter((b) => links.get(a).has(b)).map((b) => links.get(a).get(b)));
		out.push({ ids: group, score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0 });
	}
	return out.sort((a, b) => b.ids.length - a.ids.length || b.score - a.score);
}

/**
 * Tight groups of cards not in any Index. Biggest first: [{ notes, score }],
 * the most central card first.
 */
export function nebulas() {
	if (state.notes.length < SPACE_MIN_CARDS) return [];
	const listed = new Set(state.indexes.flatMap((x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id)));
	const free = state.notes.filter((n) => !listed.has(n.id) && !isPrivate(n) && rowFor(shortId(n))).map(shortId);
	return tightGroups(free, rowFor).map((g) => ({ notes: g.ids.map(noteByShort).filter(Boolean), score: g.score }));
}

// Small words that don't name what a group is about.
const PLAIN = new Set("a an and are as at be but by for from has have how i in into is it its me my of on or our so than that the their them then there these they this to too up us was we what when where which who why will with you your about after again also just more most only over some very new note notes card cards".split(" "));

const titleCase = (w) => w.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/** The words most of `lists` share (each list counted once), most shared first. */
function shared(lists, need) {
	const count = new Map();
	for (const l of lists) for (const w of new Set(l)) count.set(w, (count.get(w) || 0) + 1);
	return [...count].filter(([, k]) => k >= need).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
}

/**
 * A name for a nebula's Index, from what most of its cards share: a tag (or
 * two), else an emotion or mood word, else a word in their titles; else the
 * name of its most central card (the first).
 */
export function nebulaTitle(notes) {
	if (!notes.length) return "";
	// Shared by at least 40% of the cards, and by two at the least.
	const need = Math.max(2, Math.ceil(notes.length * 0.4));
	const tags = shared(notes.map((n) => n.tags || []), need);
	if (tags.length) {
		const [a, b] = tags;
		const both = b && b[1] >= need && `${a[0]} & ${b[0]}`.length <= 32 ? `${a[0]} & ${b[0]}` : a[0];
		return titleCase(both);
	}
	const moods = shared(notes.map((n) => [...cardEmotions(n), ...((n.article && n.article.vibe) || [])]), need);
	if (moods.length) return titleCase(moods[0][0]);
	const titleWords = notes.map((n) => ((n.title || (n.article && n.article.title) || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length >= 3 && !PLAIN.has(w) && !/^\d+$/.test(w)));
	const words = shared(titleWords, need);
	if (words.length) return titleCase(words[0][0]);
	return shortName(notes[0]);
}

// ---- Lost star -------------------------------------------------------------------

const YEAR_MS = 365.25 * 86400000;
const MONTH_MS = YEAR_MS / 12;

/** How long ago a card was saved, in words: "2 years ago", "5 months ago". */
export function agoWords(iso, now = Date.now()) {
	const d = now - Date.parse(iso);
	if (d >= YEAR_MS) {
		const y = Math.floor(d / YEAR_MS);
		return y === 1 ? "a year ago" : `${y} years ago`;
	}
	const m = Math.max(1, Math.floor(d / MONTH_MS));
	return m === 1 ? "a month ago" : `${m} months ago`;
}

/**
 * Today's lost star: the old card (three months or more) closest to the
 * cards saved today (or on the last day anything was saved, within three
 * days). `kept` is { day, id } from earlier today, so the star stays put all
 * day. Returns { note, near, day } or null.
 */
export function lostStar(kept, now = new Date()) {
	if (state.notes.length < SPACE_MIN_CARDS) return null;
	const today = dayKey(now);
	if (kept && kept.day === today) {
		const note = state.notes.find((n) => n.id === kept.id);
		const near = state.notes.find((n) => n.id === kept.near);
		return note && !isPrivate(note) ? { note, near, day: today } : null;
	}
	const since = now.getTime() - 3 * 86400000;
	const recent = state.notes.filter((n) => Date.parse(n.createdAt) >= since && !isPrivate(n));
	if (!recent.length) return null;
	const newestDay = recent.reduce((d, n) => (n.dayKey > d ? n.dayKey : d), "");
	const fresh = recent.filter((n) => n.dayKey === newestDay);
	let best = null;
	for (const minAge of [YEAR_MS, 3 * MONTH_MS]) {
		for (const n of fresh) {
			for (const e of (rowFor(shortId(n)) || {}).all || []) {
				const old = noteByShort(e.to);
				if (!old || isPrivate(old) || now.getTime() - Date.parse(old.createdAt) < minAge) continue;
				if (!best || e.s > best.s) best = { note: old, near: n, s: e.s };
			}
		}
		if (best) break;
	}
	return best && best.s >= 40 ? { note: best.note, near: best.near, day: today } : null;
}
