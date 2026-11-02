// Same Space surprises read from the cache (models/space-cache.js), no AI:
//   - Nebulas: tight groups of cards that feel alike and aren't in a box yet.
//   - Lost star: once a day, an old card close to what was saved today.
import { SPACE_MIN_CARDS } from "../config/constants.js";
import { dayKey } from "../utils/dates.js";
import { shortId } from "./note-links.js";
import { noteByShort, rowFor } from "./space-cache.js";
import { state } from "./state.js";

// ---- Nebulas --------------------------------------------------------------------

const NEBULA_NEAR = 8; // two cards must each be in the other's 8 nearest
const NEBULA_SCORE = 45; // and this close (most cards' 8th nearest is 20-57)
const NEBULA_MIN = 5;
const NEBULA_MAX = 12;

/**
 * Groups of cards not in any box, where each card is among the nearest of
 * others in the group (both ways). Biggest first: [{ notes, score }].
 */
export function nebulas() {
	if (state.notes.length < SPACE_MIN_CARDS) return [];
	const boxed = new Set(state.boxes.flatMap((b) => b.cards));
	const free = state.notes.filter((n) => !boxed.has(n.id) && rowFor(shortId(n)));
	const near = new Map(); // short ID -> Set of its close free cards
	for (const n of free) {
		const id = shortId(n);
		const list = (rowFor(id).all || []).slice(0, NEBULA_NEAR).filter((e) => e.s >= NEBULA_SCORE);
		near.set(id, new Set(list.map((e) => e.to)));
	}
	// Two-way neighbours, joined into groups.
	const parent = new Map([...near.keys()].map((id) => [id, id]));
	const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
	for (const [a, set] of near) for (const b of set) if (near.has(b) && near.get(b).has(a)) parent.set(find(a), find(b));
	const groups = new Map();
	for (const id of near.keys()) {
		const root = find(id);
		if (!groups.has(root)) groups.set(root, []);
		groups.get(root).push(id);
	}
	const out = [];
	for (const ids of groups.values()) {
		if (ids.length < NEBULA_MIN) continue;
		// The most connected cards of a big group.
		const inGroup = new Set(ids);
		const ranked = ids.map((id) => ({ id, links: [...near.get(id)].filter((x) => inGroup.has(x)).length })).sort((a, b) => b.links - a.links);
		const keep = ranked.slice(0, NEBULA_MAX).map((r) => r.id);
		const scores = keep.flatMap((id) => (rowFor(id).all || []).filter((e) => keep.includes(e.to)).map((e) => e.s));
		out.push({ notes: keep.map(noteByShort).filter(Boolean), score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0 });
	}
	return out.sort((a, b) => b.notes.length - a.notes.length || b.score - a.score);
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
		return note ? { note, near, day: today } : null;
	}
	const since = now.getTime() - 3 * 86400000;
	const recent = state.notes.filter((n) => Date.parse(n.createdAt) >= since);
	if (!recent.length) return null;
	const newestDay = recent.reduce((d, n) => (n.dayKey > d ? n.dayKey : d), "");
	const fresh = recent.filter((n) => n.dayKey === newestDay);
	let best = null;
	for (const minAge of [YEAR_MS, 3 * MONTH_MS]) {
		for (const n of fresh) {
			for (const e of (rowFor(shortId(n)) || {}).all || []) {
				const old = noteByShort(e.to);
				if (!old || now.getTime() - Date.parse(old.createdAt) < minAge) continue;
				if (!best || e.s > best.s) best = { note: old, near: n, s: e.s };
			}
		}
		if (best) break;
	}
	return best && best.s >= 40 ? { note: best.note, near: best.near, day: today } : null;
}
