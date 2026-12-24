// Indexes: lists that point to cards, like a book's table of contents. An
// Index never holds a card: each entry is only an id, so a card can be in no
// Index, one, or many, and its boxes, tags and other Indexes stay as they are.
// An entry can point to another Index too, so they nest.
//
//   { id, name, entries: [{ kind: "note" | "index", id, addedAt, by: "you" | "indexer" }],
//     createdAt, updatedAt, approvedAt,
//     about?: { tag } | { box } | { pattern },   // what it follows: a tag, a box, or a pattern (regex) over tags
//     follow?: true,               // the Smart Indexer adds new cards that fit `about`
//     skip?: [noteId],             // taken out by hand: never added back by the indexer
//     pinnedAt?,                   // pinned to the top of the Index list
//     note?,                       // its description
//     sort?: { by, dir },          // how its entries are shown (SORTS); "manual" is My order, dragged by hand
//     view?: "masonry",           // its cards as a masonry of cards (a list when missing)
//     from?: [boxId],             // the old shelves (boxes) merged into it (shelvesToIndexes)
//     metaAt?,                     // when its name, order, sort, pin… last changed (updatedAt when missing)
//     gone?: { "note:<id>": when } } // entries taken off, so a sync never brings one back (models/index-merge.js)
//
// An entry may carry `at`: when it was put back after being taken off.
// addedAt keeps its first day, so sorting by date added never jumps.
//
// AI and the app only ever suggest one (`suggestIndexes`). Nothing is made
// until the person says yes, and the Smart Indexer (`smartIndex`) only works
// on an Index the person made (`approvedAt`). Pure rules here, no storage or
// DOM: models/indexes.js keeps them, controllers/indexes.js draws them.

import { cleanTag } from "./tags.js";
import { PRIVATE_TAGS, isPrivate } from "./private-cards.js";

export const MAX_INDEX_NAME = 60;
export const MAX_INDEX_NOTE = 280;
/** How many cards a tag or a box needs before an Index is suggested. */
export const SUGGEST_AT = 8;
/** Nesting deeper than this still works; the page only says it may be hard to read. */
export const SOFT_DEPTH = 3;

export function cleanIndexName(name) {
	return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_INDEX_NAME) : "";
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isTime = (t) => typeof t === "string" && Number.isFinite(Date.parse(t));
const ids = (list) => (Array.isArray(list) ? [...new Set(list.filter((id) => typeof id === "string" && id))] : []);

function cleanAbout(about) {
	if (!about || typeof about !== "object") return null;
	if (typeof about.pattern === "string" && tagPattern(about.pattern)) return { pattern: about.pattern.trim() };
	const tag = cleanTag(about.tag);
	if (tag) return { tag };
	if (typeof about.box === "string" && about.box) return { box: about.box };
	return null;
}

/**
 * How an Index's entries can be shown. "manual" (My order) is the stored
 * order, placed by hand; the rest sort by a fact of each entry. Each has the
 * way it goes when first picked.
 */
export const SORTS = { manual: "asc", added: "desc", modified: "desc", name: "asc", type: "asc" };
export const DEFAULT_SORT = { by: "added", dir: "desc" };

/** A well-formed sort, or null. */
export function cleanSort(sort) {
	if (!sort || typeof sort !== "object" || !Object.hasOwn(SORTS, sort.by)) return null;
	return { by: sort.by, dir: sort.dir === "asc" || sort.dir === "desc" ? sort.dir : SORTS[sort.by] };
}

/** How the Index's entries are shown now. */
export const sortOf = (index) => cleanSort(index.sort) || DEFAULT_SORT;

/** Whether the Index is in My order, so its rows can be dragged. */
export const isManual = (index) => sortOf(index).by === "manual";

/** How many taken-off entries an Index remembers: the newest. */
const MAX_GONE = 500;

/** The entries taken off, without the ones listed again: { "note:<id>": when }, or null. In one order, so two devices write it the same. */
export function cleanGone(gone, listed = new Set()) {
	if (!gone || typeof gone !== "object") return null;
	const rows = Object.entries(gone).filter(([key, at]) => /^(note|index):./.test(key) && isTime(at) && !listed.has(key));
	if (!rows.length) return null;
	rows.sort((a, b) => cmp(b[1], a[1]) || cmp(a[0], b[0]));
	return Object.fromEntries(rows.slice(0, MAX_GONE));
}

/** Indexes from a backup or an older save: only well-formed ones, cleaned up. */
export function normalizeIndexes(list) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const x of list) {
		if (!x || typeof x.id !== "string" || !isTime(x.createdAt)) continue;
		const name = cleanIndexName(x.name);
		if (!name) continue;
		const seen = new Set();
		const entries = [];
		for (const e of Array.isArray(x.entries) ? x.entries : []) {
			if (!e || typeof e.id !== "string" || !e.id || (e.kind !== "note" && e.kind !== "index")) continue;
			// An Index never lists itself, and each thing once.
			if ((e.kind === "index" && e.id === x.id) || seen.has(`${e.kind}:${e.id}`)) continue;
			seen.add(`${e.kind}:${e.id}`);
			entries.push({ kind: e.kind, id: e.id, addedAt: isTime(e.addedAt) ? e.addedAt : x.createdAt, by: e.by === "indexer" ? "indexer" : "you", ...(isTime(e.at) ? { at: e.at } : {}) });
		}
		const about = cleanAbout(x.about);
		const skip = ids(x.skip);
		const note = typeof x.note === "string" ? x.note.trim().slice(0, MAX_INDEX_NOTE) : "";
		// Pinning used to mean "my order": an older pinned Index with no sort keeps its hand-made order.
		const sort = cleanSort(x.sort) || (isTime(x.pinnedAt) ? { by: "manual", dir: "asc" } : null);
		out.push({
			id: x.id,
			name,
			entries,
			createdAt: x.createdAt,
			updatedAt: isTime(x.updatedAt) ? x.updatedAt : x.createdAt,
			// Made by a person. An Index without it is never touched by the Smart Indexer.
			approvedAt: isTime(x.approvedAt) ? x.approvedAt : x.createdAt,
			...(about ? { about } : {}),
			...(about && x.follow ? { follow: true } : {}),
			...(skip.length ? { skip } : {}),
			...(isTime(x.pinnedAt) ? { pinnedAt: x.pinnedAt } : {}),
			...(sort ? { sort } : {}),
			...(note ? { note } : {}),
			...(x.view === "masonry" ? { view: "masonry" } : {}),
			...(ids(x.from).length ? { from: ids(x.from) } : {}),
			...(isTime(x.metaAt) ? { metaAt: x.metaAt } : {}),
			...(cleanGone(x.gone, seen) ? { gone: cleanGone(x.gone, seen) } : {}),
		});
	}
	return out;
}

/** Whether a card fits what an Index was made from: its tag, or being in its box. */
export const MAX_PATTERN = 120;
const patterns = new Map();

/**
 * A pattern over tags as a RegExp, or null when it is empty, too long or not
 * a regular expression. Case never matters. "/x/" and "x" read the same.
 */
export function tagPattern(text) {
	if (typeof text !== "string") return null;
	let src = text.trim();
	if (src.length > 2 && src.startsWith("/") && src.endsWith("/")) src = src.slice(1, -1);
	if (!src || src.length > MAX_PATTERN) return null;
	if (patterns.has(src)) return patterns.get(src);
	let re = null;
	try {
		re = new RegExp(src, "i");
	} catch (_) {
		re = null;
	}
	if (patterns.size > 50) patterns.clear();
	patterns.set(src, re);
	return re;
}

/**
 * What the Smart Indexer box holds, as an `about`: a plain tag ("travel",
 * "#travel") is that tag; one with pattern signs, or put in slashes, is a pattern.
 * Returns { about } or { error } in plain words.
 */
export function readAbout(text) {
	const t = typeof text === "string" ? text.trim() : "";
	if (!t) return { error: "Type a tag or a pattern." };
	const slashed = t.length > 2 && t.startsWith("/") && t.endsWith("/");
	if (!slashed && /^#?[\p{L}\p{N}_-]+$/u.test(t)) {
		const tag = cleanTag(t.replace(/^#/, ""));
		return tag ? { about: { tag } } : { error: "That tag can't be used." };
	}
	if (t.length > MAX_PATTERN + 2) return { error: `A pattern can be up to ${MAX_PATTERN} characters.` };
	if (!tagPattern(t)) return { error: "That pattern has a mistake in it." };
	return { about: { pattern: t } };
}

/** The tags a card has that an `about` reaches (never a private one). */
function tagsFit(about, note) {
	const re = tagPattern(about.pattern);
	return !!re && (note.tags || []).some((t) => !PRIVATE_TAGS.includes(t) && re.test(t));
}

export function fitsAbout(about, note, boxes = []) {
	if (!about || !note) return false;
	if (about.pattern) return tagsFit(about, note);
	if (about.tag) return (note.tags || []).includes(about.tag);
	const box = boxes.find((b) => b.id === about.box);
	if (!box) return false;
	return (box.cards || []).includes(note.id) || (!!box.tag && !(box.skip || []).includes(note.id) && (note.tags || []).includes(box.tag));
}

/** What an Index's `about` is called: "#travel" or the box's name. */
export function aboutName(about, boxes = []) {
	if (!about) return "";
	if (about.pattern) return about.pattern.startsWith("/") ? about.pattern : `/${about.pattern}/`;
	if (about.tag) return `#${about.tag}`;
	return boxes.find((b) => b.id === about.box)?.name || "a box";
}

/** A topic's key, the same for a suggestion and an Index made from it. */
export const aboutKey = (about) => (about?.pattern ? `re:${about.pattern}` : about?.tag ? `tag:${about.tag}` : about?.box ? `box:${about.box}` : "");

/**
 * Indexes worth suggesting: a tag on `at` cards or more that has no Index yet
 * (at any level: a section counts, whatever its name's spelling), whose cards
 * aren't mostly in one already, wasn't dismissed, and shares a card with an
 * Index the person made (none before their first). Biggest first. Private cards
 * and private tags never count. Each is { key, about, name, noteIds (newest first) }.
 * Suggestions only: nothing here makes an Index.
 */
export function suggestIndexes({ notes = [], indexes = [], dismissed = {}, at = SUGGEST_AT } = {}) {
	// Nothing is suggested until the person has made an Index of their own, and
	// then only a topic that shares a card with one: the app follows their lead.
	const pointed = new Set(indexes.flatMap((x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id)));
	if (!pointed.size) return [];
	const related = (list) => list.some((n) => pointed.has(n.id));
	const open = notes.filter((n) => !isPrivate(n));
	const taken = new Set(indexes.map((x) => aboutKey(x.about)).filter(Boolean));
	const takenNames = new Set(indexes.map((x) => nameKey(x.name)));
	// An Index, with its sections, that already lists most of a topic's cards covers it.
	const reach = indexes.map((x) => cardsUnder(indexes, x.id));
	const covered = (list) => reach.some((cards) => list.filter((n) => cards.has(n.id)).length >= list.length * COVERED);
	const out = [];
	const byTag = new Map();
	for (const n of open) for (const t of n.tags || []) if (!PRIVATE_TAGS.includes(t)) (byTag.get(t) || byTag.set(t, []).get(t)).push(n);
	const newest = (list) => [...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).map((n) => n.id);
	for (const [tag, list] of byTag) {
		const about = { tag };
		const key = aboutKey(about);
		if (list.length < at || taken.has(key) || dismissed[key] || takenNames.has(nameKey(tag)) || !related(list) || covered(list)) continue;
		out.push({ key, about, name: titleCase(tag), noteIds: newest(list) });
	}
	return out.sort((a, b) => b.noteIds.length - a.noteIds.length || a.name.localeCompare(b.name));
}

/** A name without its case, dashes or spacing: "Case Study" and the tag "case-study" are one topic. */
const nameKey = (name) => String(name).toLowerCase().replace(/[-_\s]+/g, " ").trim();
/** The share of a topic's cards an Index must list to cover it. */
const COVERED = 0.7;

/** "road-trips" reads "Road trips". */
export function titleCase(tag) {
	const words = String(tag).replace(/[-_]+/g, " ").trim();
	return cleanIndexName(words.charAt(0).toUpperCase() + words.slice(1));
}

/**
 * A new Index, made once a person says yes. `noteIds` keep their order and
 * come first in the list; `follow` lets the Smart Indexer add new cards that fit
 * `about` from now on.
 */
export function makeIndex({ id, name, about = null, follow = false, noteIds = [], indexIds = [], now }) {
	const clean = cleanAbout(about);
	// Each one a millisecond older than the last, so "most recently added first" keeps the order given.
	const t = Date.parse(now);
	const at = (i) => new Date(t - i).toISOString();
	const entries = [...ids(noteIds).map((nid) => ({ kind: "note", id: nid })), ...ids(indexIds).filter((x) => x !== id).map((xid) => ({ kind: "index", id: xid }))].map((e, i) => ({ ...e, addedAt: at(i), by: "you" }));
	return {
		id,
		name: cleanIndexName(name),
		entries,
		createdAt: now,
		updatedAt: now,
		approvedAt: now,
		...(clean ? { about: clean } : {}),
		...(clean && follow ? { follow: true } : {}),
	};
}

/**
 * The Smart Indexer for one Index: cards that fit its `about` and were made
 * after the person approved it, not listed yet and not taken out by hand.
 * Returns the Index with them added (by "indexer"), or the same object when
 * nothing changed. Never runs on an Index nobody approved, or one not following.
 */
export function smartIndex(index, notes, boxes = [], now = new Date().toISOString()) {
	if (!index?.approvedAt || !index.follow || !index.about) return index;
	const have = new Set(index.entries.filter((e) => e.kind === "note").map((e) => e.id));
	const skip = new Set(index.skip || []);
	const fresh = notes.filter((n) => n.createdAt > index.approvedAt && !have.has(n.id) && !skip.has(n.id) && !isPrivate(n) && fitsAbout(index.about, n, boxes));
	if (!fresh.length) return index;
	const added = fresh.map((n) => ({ kind: "note", id: n.id, addedAt: now, by: "indexer" }));
	return { ...index, entries: [...added, ...index.entries], updatedAt: now };
}

/** Adds a card or an Index to an Index (once). A card taken out before may come back by hand. */
export function addEntry(index, kind, id, now = new Date().toISOString()) {
	if ((kind === "index" && id === index.id) || index.entries.some((e) => e.kind === kind && e.id === id)) return index;
	const skip = (index.skip || []).filter((s) => !(kind === "note" && s === id));
	const { skip: _old, ...rest } = index;
	return { ...rest, ...(skip.length ? { skip } : {}), entries: [{ kind, id, addedAt: now, by: "you" }, ...index.entries], updatedAt: now };
}

/**
 * Takes one entry off an Index. Only the pointer goes: the card, its boxes and
 * its other Indexes stay. A card taken out is remembered so the Smart Indexer
 * doesn't put it back.
 */
export function removeEntry(index, kind, id, now = new Date().toISOString()) {
	if (!index.entries.some((e) => e.kind === kind && e.id === id)) return index;
	const skip = kind === "note" ?[...new Set([...(index.skip || []), id])] : index.skip || [];
	const { skip: _old, ...rest } = index;
	return { ...rest, ...(skip.length ? { skip } : {}), entries: index.entries.filter((e) => !(e.kind === kind && e.id === id)), updatedAt: now };
}

/**
 * The entries as shown, by the Index's sort. `facts` tells about each entry's
 * card or Index: { name(e), modified(e), type(e) } (models/indexes.js:
 * entryFacts). Without it, a sort that needs it falls back to when added.
 */
export function orderedEntries(index, facts = null) {
	const { by, dir } = sortOf(index);
	if (by === "manual") return index.entries;
	const sign = dir === "asc" ? 1 : -1;
	const added = (a, b) => cmp(a.addedAt, b.addedAt);
	const name = (a, b) => cmp(facts.name(a).toLowerCase(), facts.name(b).toLowerCase());
	const key =
		!facts || by === "added"
			? added
			: by === "modified"
				? (a, b) => cmp(facts.modified(a), facts.modified(b))
				: by === "name"
					? name
					: (a, b) => cmp(facts.type(a), facts.type(b)) || name(a, b) * sign;
	return [...index.entries].sort((a, b) => sign * key(a, b) || -added(a, b));
}

/**
 * Shows the entries another way. Turning to My order keeps the order shown
 * just before, so nothing jumps; the person drags from there.
 */
export function setSort(index, sort, facts = null, now = new Date().toISOString()) {
	const next = cleanSort(sort);
	if (!next) return index;
	const cur = sortOf(index);
	if (cur.by === next.by && cur.dir === next.dir && index.sort) return index;
	let entries = index.entries;
	if (next.by === "manual" && cur.by !== "manual") {
		// As the tree showed them: sections first, then cards (treeEntries).
		const shown = orderedEntries(index, facts);
		entries = [...shown.filter((e) => e.kind === "index"), ...shown.filter((e) => e.kind !== "index")];
	}
	return { ...index, entries, sort: next, updatedAt: now };
}

/**
 * Moves an entry to another place. Only an Index in My order has an order of
 * its own: any other is sorted, so it stays the same.
 */
export function moveEntry(index, from, to, now = new Date().toISOString()) {
	if (!isManual(index)) return index;
	const list = [...index.entries];
	if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return index;
	const [e] = list.splice(from, 1);
	list.splice(to, 0, e);
	return { ...index, entries: list, updatedAt: now };
}

/**
 * The Shelf, merged into the Index: every box (shelf) not merged yet becomes
 * an Index with its cards, in the box's order, following the box from now on.
 * A box with the same name as an Index joins that Index instead (its cards
 * added, nothing taken away). Merged boxes are kept in each Index's `from`,
 * so it happens once, on any device, and two devices make the same Index
 * (its id is the box's).
 *
 * What it makes carries the box's own time, never now: a device that was away
 * makes the same old Index again before its first sync, and with today's time
 * that copy won over every change made to it since on other devices.
 * Returns { changed: [Index], made, joined }.
 */
export function shelvesToIndexes({ boxes = [], indexes = [], notes = [], now, deleted = {} }) {
	// A box whose Index was deleted is done too: it never comes back on its own.
	const done = new Set([...indexes.flatMap((x) => x.from || []), ...boxes.filter((b) => b && deleted[`box-${b.id}`]).map((b) => b.id)]);
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const changed = new Map();
	let made = 0;
	let joined = 0;
	for (const box of boxes) {
		if (!box || done.has(box.id) || byId.has(`box-${box.id}`)) continue;
		const boxAt = isTime(box.updatedAt) ? box.updatedAt : isTime(box.createdAt) ? box.createdAt : now;
		const t = Date.parse(boxAt);
		const name = cleanIndexName(box.name) || "Box";
		const about = cleanTag(box.tag) ? { tag: cleanTag(box.tag) } : { box: box.id };
		// The box's own order: the cards put there by hand first, then the ones its tag brings.
		const held = (box.cards || []).filter((id) => notes.some((n) => n.id === id));
		const tagged = notes.filter((n) => !held.includes(n.id) && fitsAbout({ box: box.id }, n, boxes)).map((n) => n.id);
		const noteIds = [...held, ...tagged];
		const all = [...byId.values()];
		const same = all.find((x) => x.name.toLowerCase() === name.toLowerCase());
		if (same) {
			const have = new Set(same.entries.filter((e) => e.kind === "note").map((e) => e.id));
			const added = noteIds.filter((id) => !have.has(id)).map((id, i) => ({ kind: "note", id, addedAt: new Date(t - i).toISOString(), by: "you" }));
			const next = { ...same, entries: [...added, ...same.entries], ...(isTime(box.pinnedAt) && !same.pinnedAt ? { pinnedAt: box.pinnedAt } : {}), from: [...(same.from || []), box.id], updatedAt: now };
			byId.set(next.id, next);
			changed.set(next.id, next);
			joined++;
			continue;
		}
		const next = { ...makeIndex({ id: `box-${box.id}`, name, about, follow: true, noteIds, now: boxAt }), ...(isTime(box.pinnedAt) ? { pinnedAt: box.pinnedAt } : {}), from: [box.id] };
		byId.set(next.id, next);
		changed.set(next.id, next);
		made++;
	}
	return { changed: [...changed.values()], made, joined };
}

/**
 * Pins an Index to the top of the Index list, or unpins it. Its sort is kept
 * as it is, written out so an older reading of a pin as "my order" can't take it.
 */
export function togglePinned(index, now = new Date().toISOString()) {
	const sort = sortOf(index);
	if (index.pinnedAt) {
		const { pinnedAt: _p, ...rest } = index;
		return { ...rest, sort, updatedAt: now };
	}
	return { ...index, sort, pinnedAt: now, updatedAt: now };
}

/** The Indexes that point to `id` (a card's, or an Index's). */
export function indexesWith(indexes, kind, id) {
	return indexes.filter((x) => x.entries.some((e) => e.kind === kind && e.id === id));
}

/**
 * Where an Index or a card sits, in words, one for each Index that lists it:
 * "Social Media", or "Work › Clients" when that one is inside another. Tells two of
 * the same name apart. Empty for one no Index lists.
 */
export function placesOf(indexes, id, kind = "index") {
	const pathOf = (x, seen) => {
		const up = seen.has(x.id) ? null : indexesWith(indexes, "index", x.id)[0];
		return up && up.id !== x.id ? `${pathOf(up, new Set([...seen, x.id]))} › ${x.name}` : x.name;
	};
	return indexesWith(indexes, kind, id).filter((x) => x.id !== id).map((x) => pathOf(x, new Set([id])));
}

/** Whether putting Index `childId` inside `parentId` would make a loop (an Index inside itself). */
export function wouldLoop(indexes, parentId, childId) {
	if (parentId === childId) return true;
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const seen = new Set();
	const walk = (id) => {
		if (id === parentId) return true;
		if (seen.has(id)) return false;
		seen.add(id);
		return (byId.get(id)?.entries || []).some((e) => e.kind === "index" && walk(e.id));
	};
	return walk(childId);
}

/** How many levels of Indexes sit under this one (0: none). Loops are cut, never followed twice. */
export function depthUnder(indexes, id) {
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const walk = (xid, path) => {
		const kids = (byId.get(xid)?.entries || []).filter((e) => e.kind === "index" && byId.has(e.id) && !path.has(e.id));
		if (!kids.length) return 0;
		return 1 + Math.max(...kids.map((e) => walk(e.id, new Set([...path, e.id]))));
	};
	return walk(id, new Set([id]));
}

/** How many levels of Indexes sit over this one: the longest way up (0: none). */
export function depthOver(indexes, id) {
	const walk = (xid, path) => {
		const parents = indexesWith(indexes, "index", xid).filter((p) => !path.has(p.id));
		if (!parents.length) return 0;
		return 1 + Math.max(...parents.map((p) => walk(p.id, new Set([...path, p.id]))));
	};
	return walk(id, new Set([id]));
}

/**
 * Whether nesting `childId` inside `parentId` goes past the soft cap: allowed,
 * but the page says it may be hard to read.
 */
export function tooDeep(indexes, parentId, childId, cap = SOFT_DEPTH) {
	return depthOver(indexes, parentId) + 1 + depthUnder(indexes, childId) + 1 > cap;
}

/**
 * Every card an Index reaches, in its sections too, once each (a loop is
 * followed once). Gone cards are left out. Returns a Set of note ids.
 */
export function cardsUnder(indexes, id, noteIds = null) {
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const seen = new Set();
	const cards = new Set();
	const walk = (xid) => {
		if (seen.has(xid)) return;
		seen.add(xid);
		const x = byId.get(xid);
		if (!x) return;
		for (const e of x.entries) {
			if (e.kind === "index") walk(e.id);
			else if (!noteIds || noteIds.has(e.id)) cards.add(e.id);
		}
	};
	walk(id);
	return cards;
}

/**
 * Every card an Index reaches, in the order its page shows them, its sections'
 * too, each once: what its Play goes through (controllers/music-player.js).
 */
export function cardsInOrder(index, noteById, indexById, facts = null) {
	const seen = new Set();
	const cards = new Map();
	const walk = (x) => {
		if (!x || seen.has(x.id)) return;
		seen.add(x.id);
		for (const e of treeEntries(x, noteById, indexById, facts)) {
			if (e.kind === "index") walk(indexById.get(e.id));
			else if (!cards.has(e.id)) cards.set(e.id, noteById.get(e.id));
		}
	};
	walk(index);
	return [...cards.values()];
}

/**
 * What Masonry shows: every card an Index reaches, its sections' too, each
 * once, as one list in the Index's own sort. In My order that is the order
 * its page reads down. Each entry says which Index holds it (`owner`) and
 * where that one sits on the page (`path`), for the card's menu.
 */
export function wallEntries(index, noteById, indexById, facts = null) {
	const seen = new Set();
	const cards = new Map();
	const walk = (x, path) => {
		if (!x || seen.has(x.id)) return;
		seen.add(x.id);
		for (const e of treeEntries(x, noteById, indexById, facts)) {
			if (e.kind === "index") walk(indexById.get(e.id), `${path}/${e.id}`);
			else if (!cards.has(e.id)) cards.set(e.id, { ...e, owner: x, path });
		}
	};
	walk(index, index.id);
	return orderedEntries({ ...index, entries: [...cards.values()] }, facts);
}

/** Entries whose card or Index is gone (deleted): left out of the page, kept in case it comes back. */
export function liveEntries(index, noteById, indexById, facts = null) {
	return orderedEntries(index, facts).filter((e) => (e.kind === "note" ? noteById.has(e.id) : indexById.has(e.id)));
}

/** Pinned first (newest pin first), then newest made first. */
export function sortIndexes(list) {
	return [...list].sort((a, b) => {
		if (!!a.pinnedAt !== !!b.pinnedAt) return a.pinnedAt ? -1 : 1;
		if (a.pinnedAt && b.pinnedAt && a.pinnedAt !== b.pinnedAt) return a.pinnedAt < b.pinnedAt ? 1 : -1;
		return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
	});
}

/**
 * The Indexes at the top of the tree: the ones no other Index points to.
 * Pinned first, then newest first. Indexes that only point to each other in a
 * loop would have no top: then the oldest of them stands in.
 */
export function rootIndexes(indexes) {
	const inside = new Set(indexes.flatMap((x) => x.entries.filter((e) => e.kind === "index" && e.id !== x.id).map((e) => e.id)));
	const roots = indexes.filter((x) => !inside.has(x.id));
	const reached = new Set();
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const walk = (id) => {
		if (reached.has(id)) return;
		reached.add(id);
		for (const e of byId.get(id)?.entries || []) if (e.kind === "index") walk(e.id);
	};
	roots.forEach((x) => walk(x.id));
	const lost = indexes.filter((x) => !reached.has(x.id)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
	for (const x of lost) {
		if (reached.has(x.id)) continue;
		roots.push(x);
		walk(x.id);
	}
	return sortIndexes(roots);
}

/**
 * What one branch of the tree shows, live entries only: its sections (other
 * Indexes) first, then its cards, each in the Index's sort. In My order it
 * shows exactly the order it was given by hand.
 */
export function treeEntries(index, noteById, indexById, facts = null) {
	const live = liveEntries(index, noteById, indexById, facts);
	// A pinned section sits at the top of its Index in every sort, the last pinned first.
	const pinOf = (e) => (e.kind === "index" && indexById.get(e.id)?.pinnedAt) || "";
	const pinned = live.filter(pinOf).sort((a, b) => (pinOf(a) < pinOf(b) ? 1 : -1));
	const rest = live.filter((e) => !pinOf(e));
	if (isManual(index)) return [...pinned, ...rest];
	return [...pinned, ...rest.filter((e) => e.kind === "index"), ...rest.filter((e) => e.kind === "note")];
}
