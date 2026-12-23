// Two devices' Indexes made one. Pure rules, no storage or DOM: used by a sync
// (models/indexes.js: mergeIndexes), an import (models/restore.js) and the
// Extensions API (models/api-ops.js).
//
// An Index used to be taken whole from whichever device changed it last, so a
// card added on one device was lost to a rename on another, and a device that
// had been away wiped out newer sections. Now each entry is judged by itself:
//
// - An entry on either copy stays, unless it was taken off after it was put
//   there (`gone`).
// - The name, description, order, sort, view, pin and Smart Indexer come from the copy
//   where a person changed one of them last (`metaAt`). The Smart Indexer
//   adding a card doesn't count, so it can't win over a rename made elsewhere.
//
// Both devices work out the same answer, whichever syncs first.
import { cleanGone, normalizeIndexes, sortIndexes, wouldLoop } from "./index-rules.js";

const keyOf = (e) => `${e.kind}:${e.id}`;
const later = (a, b) => (a > b ? a : b);
/** When an entry was last put in its Index. */
const placedAt = (e) => later(e.addedAt, e.at || "");
const metaTime = (x) => x.metaAt || x.updatedAt;
const plusMs = (iso, ms = 1) => new Date(Date.parse(iso) + ms).toISOString();

const META = ["name", "note", "sort", "view", "pinnedAt", "about", "follow", "approvedAt"];
const metaOf = (x) => JSON.stringify(META.map((k) => x[k] ?? null));

/**
 * `next`, a changed copy of `prev`, with the marks a merge reads: what was
 * taken off and when, what was put back, and when its own facts last changed.
 * Every change to an Index goes through here.
 */
export function stampIndex(prev, next, now = new Date().toISOString()) {
	if (!prev || prev === next) return next;
	const updatedAt = next.updatedAt === prev.updatedAt ? now : next.updatedAt;
	const had = new Map(prev.entries.map((e) => [keyOf(e), e]));
	const has = new Set(next.entries.map(keyOf));
	const gone = {};
	for (const x of [prev, next]) for (const [key, at] of Object.entries(x.gone || {})) gone[key] = later(at, gone[key] || "");
	for (const key of had.keys()) if (!has.has(key)) gone[key] = later(updatedAt, plusMs(placedAt(had.get(key))));
	const entries = next.entries.map((e) => {
		const mark = !had.has(keyOf(e)) && gone[keyOf(e)];
		return mark && placedAt(e) <= mark ? { ...e, at: later(updatedAt, plusMs(mark)) } : e;
	});
	const stayed = (list, other) => list.map(keyOf).filter((k) => other.has(k)).join("\n");
	const moved = stayed(prev.entries, has) !== stayed(next.entries, had);
	const kept = cleanGone(gone, has);
	const { gone: _g, metaAt: _m, ...rest } = next;
	return { ...rest, entries, updatedAt, metaAt: moved || metaOf(prev) !== metaOf(next) ? updatedAt : metaTime(prev), ...(kept ? { gone: kept } : {}) };
}

/** When a person last changed an Index. The Smart Indexer's own additions don't count. */
export function touchedAt(x) {
	return [metaTime(x), ...x.entries.filter((e) => e.by !== "indexer").map(placedAt), ...Object.values(x.gone || {})].reduce(later, "");
}

/** Whether a delete marker takes the Index away: made after a person last changed it. */
export const isIndexDead = (x, deleted = {}) => !!deleted[x.id] && deleted[x.id] >= touchedAt(x);

/** An Index's content without when it changed, written one way, to compare two copies. */
const contentOf = (x) => {
	const [clean] = normalizeIndexes([x]);
	const { updatedAt: _u, metaAt: _m, ...rest } = clean || x;
	return JSON.stringify(rest);
};

/** One Index from two copies of it. `inOther(e, owner, x)`: the section moved to another Index since (mergeIndexLists). */
function mergeOne(a, b, inOther = () => false) {
	if (contentOf(a) === contentOf(b)) return a;
	// The copy whose own facts and order count: changed by a person last. A tie is settled the same way on every device.
	const rank = (x) => [metaTime(x), x.updatedAt, contentOf(x)];
	const [ra, rb] = [rank(a), rank(b)];
	const i = ra.findIndex((v, k) => v !== rb[k]);
	const [lead, other] = i < 0 || ra[i] > rb[i] ? [a, b] : [b, a];
	const gone = {};
	for (const x of [a, b]) for (const [key, at] of Object.entries(x.gone || {})) gone[key] = later(at, gone[key] || "");
	const skip = new Set([...(a.skip || []), ...(b.skip || [])]);

	const find = (x) => new Map(x.entries.map((e) => [keyOf(e), e]));
	const [inLead, inOtherCopy] = [find(lead), find(other)];
	const stays = (e, missingFrom) => {
		const key = keyOf(e);
		if (gone[key] && gone[key] >= placedAt(e)) return false;
		// Taken off by hand on one device, then added again by the Smart Indexer on one that didn't know.
		if (e.by === "indexer" && (gone[key] || (e.kind === "note" && skip.has(e.id)))) return false;
		if (!missingFrom || gone[key]) return true;
		// Taken off before removals kept their time (Indexes from older versions of the app).
		if (e.kind === "note") return !((missingFrom.skip || []).includes(e.id) && missingFrom.updatedAt > placedAt(e));
		return !inOther(e, missingFrom);
	};
	const pick = (key) => {
		const [x, y] = [inLead.get(key), inOtherCopy.get(key)];
		const e = x && y ? (placedAt(y) > placedAt(x) ? y : x) : x || y;
		return stays(e, x && y ? null : x ? other : lead) ? e : null;
	};
	const entries = lead.entries.map((e) => pick(keyOf(e))).filter(Boolean);
	// What only the other copy lists goes after the entry it followed there, or first.
	let after = -1;
	for (const e of other.entries) {
		const key = keyOf(e);
		const at = entries.findIndex((x) => keyOf(x) === key);
		if (at >= 0) after = at;
		else if (!inLead.has(key) && pick(key)) entries.splice(++after, 0, e);
	}

	const listed = new Set(entries.map(keyOf));
	const left = [...skip].filter((id) => !listed.has(`note:${id}`)).sort();
	const kept = cleanGone(gone, listed);
	const from = [...new Set([...(a.from || []), ...(b.from || [])])].sort();
	const { skip: _s, gone: _g, from: _f, ...rest } = lead;
	return {
		...rest,
		entries,
		createdAt: a.createdAt < b.createdAt ? a.createdAt : b.createdAt,
		metaAt: metaTime(lead),
		...(left.length ? { skip: left } : {}),
		...(from.length ? { from } : {}),
		...(kept ? { gone: kept } : {}),
	};
}

/** Cuts any loop two devices made together (A put in B here, B in A there): the link made last goes. */
function cutLoops(byId) {
	const links = [];
	for (const x of byId.values()) for (const e of x.entries) if (e.kind === "index" && byId.has(e.id)) links.push({ owner: x.id, e });
	links.sort((p, q) => (placedAt(p.e) < placedAt(q.e) ? -1 : placedAt(p.e) > placedAt(q.e) ? 1 : p.owner + p.e.id < q.owner + q.e.id ? -1 : 1));
	// Put back oldest first; one that would close a loop stays out.
	const tree = new Map([...byId.keys()].map((id) => [id, { id, entries: [] }]));
	for (const { owner, e } of links) {
		if (!wouldLoop([...tree.values()], owner, e.id)) {
			tree.get(owner).entries.push(e);
			continue;
		}
		const x = byId.get(owner);
		const gone = cleanGone({ ...(x.gone || {}), [keyOf(e)]: placedAt(e) });
		byId.set(owner, { ...x, entries: x.entries.filter((y) => y !== e), gone });
	}
}

/**
 * The Index a shelf's copy (`box-<id>`) should have joined, when a device that
 * was away made it again: the one the shelf was merged into, or an older Index of the
 * same name, which is what a shelf joins (index-rules.js: shelvesToIndexes).
 */
function twinOf(x, list) {
	if (!x.id.startsWith("box-")) return null;
	const boxId = x.id.slice(4);
	const others = list.filter((y) => y.id !== x.id);
	return (
		others.find((y) => (y.from || []).includes(boxId)) ||
		others.find((y) => !y.id.startsWith("box-") && y.createdAt <= x.createdAt && y.name.toLowerCase() === x.name.toLowerCase()) ||
		null
	);
}

/**
 * Folds each shelf made into an Index twice into the one it belongs to: every
 * entry comes along, and Indexes that listed the copy list the other one.
 * Returns { list, folded: { id: when } }, the copies' delete markers.
 */
export function foldTwins(list) {
	const byId = new Map(list.map((x) => [x.id, x]));
	const folded = {};
	for (const { id } of [...list].sort((a, b) => (a.id < b.id ? -1 : 1))) {
		const x = byId.get(id);
		const twin = x && twinOf(x, [...byId.values()]);
		if (!twin) continue;
		const at = touchedAt(x);
		const have = new Set(twin.entries.map(keyOf));
		// Nothing listed twice, never itself, and no loop.
		const come = x.entries.filter((e) => !have.has(keyOf(e)) && !(e.kind === "index" && wouldLoop([...byId.values()], twin.id, e.id)) && !(twin.gone?.[keyOf(e)] >= placedAt(e)) && !(e.kind === "note" && (twin.skip || []).includes(e.id)));
		const next = {
			...twin,
			entries: [...twin.entries.filter((e) => keyOf(e) !== `index:${id}`), ...come],
			from: [...new Set([...(twin.from || []), ...(x.from || []), id.slice(4)])].sort(),
			...(twin.about || !x.about ? {} : { about: x.about, ...(x.follow ? { follow: true, approvedAt: x.approvedAt } : {}) }),
			...(twin.pinnedAt || !x.pinnedAt ? {} : { pinnedAt: x.pinnedAt }),
			metaAt: metaTime(twin),
			updatedAt: plusMs(later(twin.updatedAt, x.updatedAt)),
		};
		byId.delete(id);
		byId.set(twin.id, next);
		for (const y of [...byId.values()]) {
			const e = y.entries.find((v) => v.kind === "index" && v.id === id);
			if (!e) continue;
			const there = y.entries.some((v) => v.kind === "index" && v.id === twin.id);
			const swap = !there && !wouldLoop([...byId.values()], y.id, twin.id);
			byId.set(y.id, {
				...y,
				entries: y.entries.flatMap((v) => (v !== e ? [v] : swap ? [{ ...v, id: twin.id }] : [])),
				gone: cleanGone({ ...(y.gone || {}), [`index:${id}`]: placedAt(e) }),
				metaAt: metaTime(y),
				updatedAt: plusMs(y.updatedAt),
			});
		}
		folded[id] = at;
	}
	return { list: Object.keys(folded).length ? sortIndexes([...byId.values()]) : list, folded };
}

/**
 * Merges Indexes from Drive (or an import) into this device's. A delete newer
 * than a person's last change to an Index removes it. Returns
 * { list, changed, stale, folded }: how many changed here, whether Drive lacks
 * something this device has, and the delete markers of doubles put together.
 */
export function mergeIndexLists(mine, incoming, deleted = {}) {
	const here = new Map(mine.map((x) => [x.id, x]));
	const there = new Map(incoming.map((x) => [x.id, x]));
	// When each section was last put in each Index, on either device.
	const homes = new Map();
	for (const x of [...mine, ...incoming]) for (const e of x.entries) if (e.kind === "index") (homes.get(e.id) || homes.set(e.id, []).get(e.id)).push({ owner: x.id, at: placedAt(e) });
	const movedSince = (e, missingFrom) => missingFrom.updatedAt > placedAt(e) && (homes.get(e.id) || []).some((h) => h.owner !== missingFrom.id && h.at > placedAt(e));

	const byId = new Map();
	for (const id of new Set([...here.keys(), ...there.keys()])) {
		const [a, b] = [here.get(id), there.get(id)];
		const x = a && b ? mergeOne(a, b, movedSince) : a || b;
		if (!isIndexDead(x, deleted)) byId.set(id, x);
	}
	cutLoops(byId);
	const { list, folded } = foldTwins([...byId.values()]);

	let changed = 0;
	let stale = false;
	const out = list.map((x) => {
		const [a, b] = [here.get(x.id), there.get(x.id)];
		const content = contentOf(x);
		// Drive's copy as it is, this device's, or a new one, later than both so every device takes it.
		if (b && contentOf(b) === content) {
			if (!a || contentOf(a) !== content || a.updatedAt !== b.updatedAt) changed++;
			return b;
		}
		stale = true;
		if (a && contentOf(a) === content && (!b || a.updatedAt > b.updatedAt)) return a;
		changed++;
		return { ...x, updatedAt: plusMs([a?.updatedAt, b?.updatedAt, x.updatedAt].filter(Boolean).reduce(later)) };
	});
	const left = new Set(out.map((x) => x.id));
	for (const id of here.keys()) if (!left.has(id)) changed++;
	if ([...there.keys()].some((id) => !left.has(id))) stale = true;
	return { list: sortIndexes(out), changed, stale, folded };
}
