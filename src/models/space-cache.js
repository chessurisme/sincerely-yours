// Same Space's cache: every card's nearest cards, kept in IndexedDB ("space")
// and in memory once read. Opening Same Space is a lookup here, never a
// search. A row:
//   { id,        the card's short ID
//     at,        when its lists were last worked out (ISO)
//     v,         the model version that worked them out
//     all,       its SPACE_KEPT nearest cards of any kind, closest first
//     images,    a picture card's nearest pictures (pictures only)
//     stale }    true when the lists should be worked out again
// An entry in a list is { to, s, parts } (models/space-score.js).
//
// Rows are read once, after the thread is on screen; until then `listsFor`
// reads the one row it's asked for. Changes are written together, at most
// every two seconds, and mark the cache as changed for Drive
// (services/space/sync.js).
import { SPACE_KEPT, SPACE_SHOWN } from "../config/constants.js";
import { db } from "./db.js";
import { shortId } from "./note-links.js";
import { insertEntry, removeEntry } from "./space-score.js";
import { state } from "./state.js";

const rows = new Map(); // short ID -> row
let loaded = false;
let loading = null;
let back = null; // short ID -> Set of short IDs whose lists hold it (built on first need)
const toWrite = new Set();
const toDelete = new Set();
let writeTimer = 0;
const listeners = new Set();

const WRITE_EVERY_MS = 2000;

/** Reads every row into memory (once). */
export function loadCache() {
	if (loaded) return Promise.resolve();
	if (!loading)
		loading = db
			.allRows("space")
			.then((all) => {
				// A row changed before the read finished is newer than the one read.
				for (const r of all) if (!rows.has(r.id)) rows.set(r.id, r);
				loaded = true;
				back = null;
			})
			.catch(() => {
				loading = null;
			});
	return loading;
}

export const cacheLoaded = () => loaded;

/** A card's row: from memory, or (before the cache is read) from IndexedDB. */
export async function listsFor(id) {
	if (rows.has(id) || loaded) return rows.get(id) || null;
	const r = await db.getRow("space", id).catch(() => null);
	if (r && !rows.has(id)) rows.set(id, r);
	return rows.get(id) || null;
}

export const rowFor = (id) => rows.get(id) || null;
export const cachedIds = () => [...rows.keys()];
export const cacheSize = () => rows.size;

/** Tells `fn(ids)` whenever lists change. */
export function onCacheChange(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

function changed(ids) {
	for (const id of ids) {
		toWrite.add(id);
		toDelete.delete(id);
	}
	scheduleWrite();
	for (const fn of listeners) fn(ids);
}

function scheduleWrite() {
	if (writeTimer) return;
	writeTimer = setTimeout(flushCache, WRITE_EVERY_MS);
}

/** Writes what changed now (also on the way out of the page). */
export async function flushCache() {
	clearTimeout(writeTimer);
	writeTimer = 0;
	const puts = [...toWrite].map((id) => rows.get(id)).filter(Boolean);
	const dels = [...toDelete];
	toWrite.clear();
	toDelete.clear();
	if (!puts.length && !dels.length) return;
	try {
		if (puts.length) await db.putRows("space", puts);
		if (dels.length) await db.deleteRows("space", dels);
		await db.setSetting("spaceDirty", true);
	} catch (_) {
		/* tried again on the next change */
		puts.forEach((r) => toWrite.add(r.id));
		dels.forEach((id) => toDelete.add(id));
	}
}

function backIndex() {
	if (back) return back;
	back = new Map();
	for (const r of rows.values()) for (const e of [...(r.all || []), ...(r.images || [])]) addBack(e.to, r.id);
	return back;
}

function addBack(to, from) {
	if (!back) return;
	if (!back.has(to)) back.set(to, new Set());
	back.get(to).add(from);
}

/** Sets a card's lists, as just worked out. */
export function setLists(id, { all, images }, { v, at = new Date().toISOString() } = {}) {
	const old = rows.get(id);
	const row = { id, at, v, all: all || [] };
	if (images && images.length) row.images = images;
	rows.set(id, row);
	if (back) {
		for (const e of [...((old && old.all) || []), ...((old && old.images) || [])]) back.get(e.to)?.delete(id);
		for (const e of [...row.all, ...(row.images || [])]) addBack(e.to, id);
	}
	changed([id]);
}

/** Puts `e` on card `id`'s list (`images` for its pictures list) when it's close enough. */
export function offerEntry(id, e, { images = false } = {}) {
	const row = rows.get(id);
	if (!row) return false;
	const key = images ? "images" : "all";
	const next = insertEntry(row[key] || [], e, SPACE_KEPT);
	if (!next) return false;
	rows.set(id, { ...row, [key]: next });
	addBack(e.to, id);
	changed([id]);
	return true;
}

/** The weakest score on a card's list (-1 when it has room), for the math worker. */
export function weakest(id, { images = false } = {}) {
	const list = (rows.get(id) || {})[images ? "images" : "all"] || [];
	return list.length < SPACE_KEPT ? -1 : list[list.length - 1].s;
}

/**
 * A card is gone: its row goes, and it's taken off every list. A list left
 * with fewer than SPACE_SHOWN is marked stale; until then its spares fill in.
 */
export function removeFromCache(id) {
	const holders = [...(backIndex().get(id) || [])];
	const touched = [];
	for (const from of holders) {
		const row = rows.get(from);
		if (!row) continue;
		const all = removeEntry(row.all || [], id);
		const images = row.images ? removeEntry(row.images, id) : null;
		if (!all && !images) continue;
		const next = { ...row, ...(all ? { all } : {}), ...(images ? { images } : {}) };
		if ((next.all || []).length < SPACE_SHOWN) next.stale = true;
		rows.set(from, next);
		touched.push(from);
	}
	back.delete(id);
	if (rows.delete(id)) {
		toDelete.add(id);
		toWrite.delete(id);
	}
	changed(touched);
	for (const fn of listeners) fn([id]);
}

/** Marks lists to be worked out again (a box changed, the model changed). */
export function markStale(ids) {
	const touched = [];
	for (const id of ids) {
		const row = rows.get(id);
		if (row && !row.stale) {
			rows.set(id, { ...row, stale: true });
			touched.push(id);
		}
	}
	if (touched.length) changed(touched);
}

export const staleIds = () => [...rows.values()].filter((r) => r.stale).map((r) => r.id);

/** Throws away every list (Rebuild, Delete the model, a wiped device). */
export async function clearCache() {
	rows.clear();
	back = null;
	toWrite.clear();
	toDelete.clear();
	clearTimeout(writeTimer);
	writeTimer = 0;
	await db.clearRows("space").catch(() => {});
	for (const fn of listeners) fn([]);
}

/**
 * Lists from another device (space.json on Drive): each card's newer copy
 * wins. Returns how many rows came in.
 */
export function mergeLists(remote) {
	const ids = [];
	for (const r of remote) {
		const mine = rows.get(r.id);
		if (mine && mine.at >= r.at) continue;
		rows.set(r.id, r);
		ids.push(r.id);
	}
	if (ids.length) {
		back = null;
		changed(ids);
	}
	return ids.length;
}

// ---- Cards by short ID ----------------------------------------------------------

let byShortFor = null;
let byShort = new Map();

/** The card with this short ID (lists name cards by short ID). */
export function noteByShort(id) {
	if (byShortFor !== state.notes) {
		byShort = new Map(state.notes.map((n) => [shortId(n), n]));
		byShortFor = state.notes;
	}
	return byShort.get(id) || null;
}
