// Same Space: how close two cards are, and the lists of nearest cards. Pure math, no
// DOM and no app state, so the worker and the tests can use it as it is. The eight
// things compared: docs/wiki/same-space.md.
import { SPACE_KEPT, SPACE_MATCH_MIN, SPACE_WEIGHTS } from "../config/constants.js";
import { moodScore } from "./space-mood.js";

export const PARTS = ["meaning", "look", "color", "tags", "box", "links", "time", "mood"];
// A thread the pair can't have (no pictures, say): kept as this in `parts`.
export const NONE = 255;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ---- Vectors ----------------------------------------------------------------
//
// The models give each card a list of numbers of length 1 (normalized), so
// how close two are is their dot product: 1 the same, 0 unrelated. They're
// kept as whole numbers from -127 to 127, one byte each.

/** A normalized Float32Array as one byte per number. */
export function quantize(vec) {
	let len = 0;
	for (let i = 0; i < vec.length; i++) len += vec[i] * vec[i];
	len = Math.sqrt(len) || 1;
	const out = new Int8Array(vec.length);
	for (let i = 0; i < vec.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round((vec[i] / len) * 127)));
	return out;
}

/** How alike two byte vectors are: about -1 to 1. */
export function cosine(a, b) {
	let sum = 0;
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++) sum += a[i] * b[i];
	return sum / 16129; // 127 * 127
}

// Raw closeness means different things for different models and pairs, so
// each is spread out from "unrelated" (0) to "very alike" (1). Tune here.
// Meaning, measured on 63 short notes in 8 topics with the text model: two
// notes on the same topic are usually 0.12-0.37 apart (half above 0.19),
// two on different topics -0.02-0.18 (97% below 0.24).
const MEANING_FROM = 0.05;
const MEANING_SPAN = 0.35;
const LOOK_PICTURES_FROM = 0.45; // picture beside picture
const LOOK_PICTURES_SPAN = 0.45;
const LOOK_WORDS_FROM = 0.12; // picture beside a note's words
const LOOK_WORDS_SPAN = 0.18;

export const meaningScore = (cos) => clamp01((cos - MEANING_FROM) / MEANING_SPAN);

/** `aIsPicture` / `bIsPicture`: whose look comes from a picture (else from words). Words beside words don't count: meaning has them. */
export function lookScore(cos, aIsPicture, bIsPicture) {
	if (aIsPicture && bIsPicture) return clamp01((cos - LOOK_PICTURES_FROM) / LOOK_PICTURES_SPAN);
	if (aIsPicture || bIsPicture) return clamp01((cos - LOOK_WORDS_FROM) / LOOK_WORDS_SPAN);
	return NONE;
}

// ---- Colors -------------------------------------------------------------------

/** "#rrggbb" or [r, g, b] (0-255) as Lab [L, a, b]. */
export function toLab(rgb) {
	const [r, g, b] = (typeof rgb === "string" ? [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16)) : rgb).map((v) => {
		const c = v / 255;
		return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
	});
	const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
	const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
	const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)].map((v) => Math.round(v));
}

const labDistance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/** How alike two sets of Lab colors are: each color's nearest in the other set, both ways. */
export function colorScore(a, b) {
	if (!a || !b || !a.length || !b.length) return NONE;
	const near = (from, to) => {
		let sum = 0;
		for (const c of from) {
			let best = Infinity;
			for (const d of to) best = Math.min(best, labDistance(c, d));
			sum += best;
		}
		return sum / from.length;
	};
	return clamp01(1 - (near(a, b) + near(b, a)) / 2 / 40);
}

// ---- Tags, boxes, links, time -------------------------------------------------------

/** How rare each tag is, from how many cards have it: rarer counts more. */
export function tagWeights(cards) {
	const count = new Map();
	for (const c of cards) for (const t of c.tags || []) count.set(t, (count.get(t) || 0) + 1);
	const total = Math.max(1, cards.length);
	const out = new Map();
	for (const [t, n] of count) out.set(t, Math.log(1 + total / n));
	return out;
}

/** Shared tags over all the tags of the two, each counted by its rarity. */
export function tagScore(a, b, weights) {
	if (!a || !b || !a.length || !b.length) return 0;
	// Most pairs share none: nothing to weigh.
	if (!a.some((t) => b.includes(t))) return 0;
	const all = new Set([...a, ...b]);
	let shared = 0;
	let union = 0;
	for (const t of all) {
		const w = weights.get(t) || 1;
		union += w;
		if (a.includes(t) && b.includes(t)) shared += w;
	}
	return union ? shared / union : 0;
}

/** One shared box 0.6, two 0.84, three 0.94 … */
export function boxScore(a, b) {
	if (!a || !b || !a.length || !b.length) return 0;
	let shared = 0;
	for (const id of a) if (b.includes(id)) shared++;
	return shared ? 1 - 0.4 ** shared : 0;
}

/** 1 when either card links to the other. `links` are short IDs. */
export function linkScore(a, b) {
	return (a.links || []).includes(b.id) || (b.links || []).includes(a.id) ? 1 : 0;
}

/** `day`: days since 1970. Same week counts most; the same day another year counts too. */
export function timeScore(dayA, dayB) {
	if (!Number.isFinite(dayA) || !Number.isFinite(dayB)) return 0;
	const d = Math.abs(dayA - dayB);
	if (d <= 7) return 1 - d / 8;
	const yearsOff = d % 365.25;
	return d > 300 && (yearsOff <= 1.5 || yearsOff >= 363.75) ? 0.7 : 0;
}

// ---- Mixing -------------------------------------------------------------------------

/** All eight threads between two cards, each 0-1 (or NONE). */
export function threadParts(a, b, weights) {
	return [
		a.t && b.t ? meaningScore(cosine(a.t, b.t)) : NONE,
		a.l && b.l ? lookScore(cosine(a.l, b.l), a.pic, b.pic) : NONE,
		colorScore(a.c, b.c),
		tagScore(a.tags, b.tags, weights),
		boxScore(a.boxes, b.boxes),
		linkScore(a, b),
		timeScore(a.day, b.day),
		moodScore(a.mood, b.mood),
	];
}

/** The threads mixed into one score, 0-1, over the threads the two both have. */
export function blend(parts, weights = SPACE_WEIGHTS) {
	let sum = 0;
	let total = 0;
	PARTS.forEach((k, i) => {
		const p = parts[i];
		if (p === NONE || p === undefined) return;
		const w = weights[k] || 0;
		total += w;
		sum += w * p;
	});
	return total ? sum / total : 0;
}

/** A deliberate connection supports similarity instead of being diluted by unrelated signals. */
export function relationshipScore(parts, weights = SPACE_WEIGHTS) {
	const value = i => parts[i] === NONE ? 0 : parts[i] || 0;
	const link = value(5) * 0.7 * Math.min(1, (weights.links || 0) / SPACE_WEIGHTS.links);
	const tags = value(3) * 0.22 * Math.min(1, (weights.tags || 0) / SPACE_WEIGHTS.tags);
	const box = value(4) * 0.24 * Math.min(1, (weights.box || 0) / SPACE_WEIGHTS.box);
	return 1 - (1 - blend(parts, weights)) * (1 - link) * (1 - tags) * (1 - box);
}

/** The threads worth saying why two cards are close, strongest first (at most two). */
export function whyOf(parts, weights = SPACE_WEIGHTS) {
	const support = { links: 0.7, tags: 0.22, box: 0.24 };
	return PARTS.map((k, i) => ({ k, p: parts[i], w: parts[i] * (support[k] ? support[k] * Math.min(1, (weights[k] || 0) / SPACE_WEIGHTS[k]) : weights[k] || 0) }))
		.filter((x) => x.w > 0 && x.p !== NONE && x.p >= (x.k === "time" ? 0.6 : 0.5))
		.sort((a, b) => b.w - a.w)
		.slice(0, 2)
		.map((x) => x.k);
}

// ---- Lists of nearest cards ----------------------------------------------------------
//
// A card's list: [{ to, s, parts }], closest first. `to` is the other card's
// short ID, `s` its score (0-100) and `parts` each thread's (0-100, or NONE).

/** A thread's 0-1 numbers as whole numbers 0-100, NONE kept. */
export const partsToBytes = (parts) => parts.map((p) => (p === NONE ? NONE : Math.round(p * 100)));
const bytesToParts = (bytes) => bytes.map((b) => (b === NONE ? NONE : b / 100));

export function entry(to, parts, weights = SPACE_WEIGHTS) {
	return { to, s: Math.round(relationshipScore(parts, weights) * 100), parts: partsToBytes(parts) };
}

const byScore = (a, b) => b.s - a.s || (a.to < b.to ? -1 : 1);

/** The `keep` best of `entries`, closest first. */
export function topEntries(entries, keep = SPACE_KEPT) {
	return entries.slice().sort(byScore).slice(0, keep);
}

/**
 * `list` with `e` in its place (or `e` replacing an older entry for the same
 * card): null when nothing changed (it didn't beat the weakest of a full list).
 */
export function insertEntry(list, e, keep = SPACE_KEPT) {
	const old = list.find((x) => x.to === e.to);
	if (old && old.s === e.s && old.parts.every((p, i) => p === e.parts[i])) return null;
	const rest = old ? list.filter((x) => x !== old) : list;
	// A new card that doesn't beat the weakest of a full list stays off it.
	if (!old && rest.length >= keep && byScore(e, rest[rest.length - 1]) > 0) return null;
	return topEntries([...rest, e], keep);
}

/** `list` without card `to` (null when it wasn't there). */
export function removeEntry(list, to) {
	const next = list.filter((x) => x.to !== to);
	return next.length === list.length ? null : next;
}

/** The weakest score a card to beat to get on a full list (-1: the list has room). */
export function threshold(list, keep = SPACE_KEPT) {
	return list.length < keep ? -1 : list[list.length - 1].s;
}

/** The list sorted again with other weights (the vibe dial), without the AI. */
export function resort(list, weights) {
	return list.map((e) => ({ ...e, s: Math.round(relationshipScore(bytesToParts(e.parts), weights) * 100) })).sort(byScore);
}

/** A lens searches the whole placed library, rather than reranking a mixed shortlist. */
export function neighborsOf(a, cards, importance, { mix = SPACE_WEIGHTS, picturesOnly = false, types = null } = {}) {
	if (!a?.t) return null;
	const found = [];
	for (const b of cards) {
		if (b.id === a.id || !b.t || b.gone || (picturesOnly && !(b.isPicture ?? b.pic))) continue;
		if (types?.length && !types.includes(b.kind)) continue;
		const e = entry(b.id, threadParts(a, b, importance), mix);
		if (e.s >= SPACE_MATCH_MIN) found.push(e);
	}
	return topEntries(found);
}

const SURPRISE_DAYS = 180; // saved this far apart is far in time
const SURPRISE_IDEA = 50; // at least this alike in what they're about (0-100)

/**
 * Cards close in idea but far in time, or of another kind, that nothing else joins
 * (no shared tag or Index, no link): the finds a list of the closest cards never
 * reaches. `skip`: short IDs already shown. Best first.
 */
export function surprisesOf(a, cards, importance, { skip = [], count = 3 } = {}) {
	if (!a?.t) return [];
	const shown = new Set(skip);
	const found = [];
	for (const b of cards) {
		if (b === a || b.id === a.id || !b.t || b.gone || shown.has(b.id)) continue;
		const days = Math.abs(a.day - b.day);
		const far = days >= SURPRISE_DAYS;
		if (!far && (!a.kind || !b.kind || a.kind === b.kind)) continue;
		const idea = meaningScore(cosine(a.t, b.t)) * 100;
		if (idea < SURPRISE_IDEA) continue;
		const e = entry(b.id, threadParts(a, b, importance));
		if (e.parts[3] > 0 || e.parts[4] > 0 || e.parts[5] > 0) continue;
		found.push({ e, rank: idea + (far ? 10 + Math.min(20, days / 100) : 0) + (a.kind !== b.kind ? 10 : 0) });
	}
	return found.sort((x, y) => y.rank - x.rank || (x.e.to < y.e.to ? -1 : 1)).slice(0, count).map((f) => f.e);
}

/** Why this entry is on the list: thread names, strongest first. */
export const entryWhy = (e, weights) => whyOf(bytesToParts(e.parts), weights);

// ---- Packing for Drive --------------------------------------------------------------
//
// One entry as one short string, "8b1e44a0:92:5a00281e640000": the card, its
// score, then each thread as two hex digits ("ff" for NONE).

export function packEntry(e) {
	return `${e.to}:${e.s}:${e.parts.map((p) => p.toString(16).padStart(2, "0")).join("")}`;
}

export function unpackEntry(text) {
	if (typeof text !== "string") return null;
	const m = /^([a-z0-9]{1,16}):(\d{1,3}):((?:[0-9a-f]{2}){7,8})$/.exec(text);
	if (!m) return null;
	const parts = m[3].match(/../g).map((h) => parseInt(h, 16));
	if (parts.some((p) => p !== NONE && p > 100)) return null;
	return { to: m[1], s: Math.min(100, Number(m[2])), parts };
}

export const packList = (list) => (list || []).map(packEntry);
export const unpackList = (list) => (Array.isArray(list) ? list.map(unpackEntry).filter(Boolean) : []);
