// Keeps what people write on a card (the notes pad's pages) from being lost.
//
//   - keepWriting(incoming, other): when one copy of a note replaces another
//     (a sync, an import), any page or first-page text the incoming copy lacks
//     is kept from the other one, unless it was removed on purpose (its mark in
//     models/annotation-pages.js). Pages removed on purpose stay removed. A
//     video's transcript is kept too: the newer of the two, or the only one
//     (a copy from a device whose app predates transcripts has none).
//   - lostWriting(before, after): what a save removes without such a mark: the
//     database keeps a safety copy then (models/db.js) and the Debug page says so.
//   - withCopyBack(note, copy): an earlier safety copy brought back, adding what
//     is missing and never writing over what is there.
//
// No DOM: the database, the service worker and the tests use it too.
import { FIRST_PAGE } from "./annotation-pages.js";
import { mergeCaptions } from "./captions.js";

const pagesOf = (n) => (n && Array.isArray(n.annotationPages) ? n.annotationPages : []);
const ordered = (list) => [...list].sort((a, b) => ((a.createdAt || "") < (b.createdAt || "") ? -1 : (a.createdAt || "") > (b.createdAt || "") ? 1 : a.id < b.id ? -1 : 1));
const later = (a = "", b = "") => (a > b ? a : b);

/** Both copies' marks of deleted pages, the later time for each. */
function tombstonesOf(a, b) {
	const out = { ...((b && b.pagesDeleted) || {}) };
	for (const [id, at] of Object.entries((a && a.pagesDeleted) || {})) out[id] = later(out[id], at);
	return out;
}

/** Deleted on purpose after it was last written. */
const isDeleted = (tombs, p) => !!tombs[p.id] && tombs[p.id] >= (p.updatedAt || p.createdAt || "");

/** The writing on a note: its first page and its other pages. */
export function writingOf(n) {
	return { annotation: (n && n.annotation) || "", pages: pagesOf(n).map((p) => ({ id: p.id, body: p.body || "", createdAt: p.createdAt || "" })) };
}

export function hasWriting(n) {
	const w = writingOf(n);
	return !!w.annotation.trim() || w.pages.some((p) => p.body.trim());
}

/** Whether two notes (or copies) hold the same writing. */
export function sameWriting(a, b) {
	const x = writingOf(a);
	const y = writingOf(b);
	return x.annotation === y.annotation && JSON.stringify(x.pages.map((p) => [p.id, p.body])) === JSON.stringify(y.pages.map((p) => [p.id, p.body]));
}

/** Of two copies' transcripts, the one to keep: the only one, or the one loaded later (`incoming`'s on a tie). */
function newerTranscript(mine, theirs) {
	const has = (t) => !!(t && Array.isArray(t.cues) && t.cues.length);
	if (!has(theirs)) return mine;
	if (!has(mine)) return theirs;
	return (theirs.at || "") > (mine.at || "") ? theirs : mine;
}

/**
 * `incoming` with the writing `other` has and it lacks: pages missing from it
 * (not deleted on purpose), a newer copy of a page, and first-page text it
 * emptied without the mark. Pages deleted on purpose on either side are left
 * out. Returns `incoming` itself when nothing needs keeping.
 */
export function keepWriting(incoming, other) {
	if (!incoming || !other || incoming === other) return incoming;
	const tombs = tombstonesOf(incoming, other);
	const byId = new Map(pagesOf(incoming).map((p) => [p.id, p]));
	let changed = false;
	for (const p of pagesOf(other)) {
		const cur = byId.get(p.id);
		if (!cur) {
			// An empty page on the other side is nothing to keep.
			if ((p.body || "").trim() && !isDeleted(tombs, p)) {
				byId.set(p.id, p);
				changed = true;
			}
		} else if ((p.updatedAt || "") > (cur.updatedAt || "") && p.body !== cur.body) {
			byId.set(p.id, p);
			changed = true;
		}
	}
	for (const p of [...byId.values()]) {
		if (isDeleted(tombs, p)) {
			byId.delete(p.id);
			changed = true;
		}
	}
	let annotation = incoming.annotation || "";
	const cleared = later(incoming.annotationClearedAt, other.annotationClearedAt);
	const otherText = other.annotation || "";
	// Emptied on the incoming side without the mark (or before the other side wrote it): keep it.
	if (!annotation && otherText && !(cleared && cleared >= (other.updatedAt || ""))) {
		annotation = otherText;
		changed = true;
	}
	// A transcript is never removed on purpose: the one copy that has it, or the newer.
	const transcript = newerTranscript(incoming.transcript, other.transcript);
	if (transcript !== incoming.transcript) changed = true;
	// Nor is a picture's caption: taken off by hand, it leaves an empty one (models/captions.js).
	const captions = mergeCaptions(incoming.captions, other.captions);
	if (captions !== incoming.captions) changed = true;
	const tombsChanged = JSON.stringify(tombs) !== JSON.stringify(incoming.pagesDeleted || {});
	const clearChanged = cleared !== (incoming.annotationClearedAt || "");
	if (!changed && !tombsChanged && !clearChanged) return incoming;
	const { annotationPages, annotation: _a, pagesDeleted, annotationClearedAt, ...rest } = incoming;
	const pages = ordered([...byId.values()]);
	const out = { ...rest };
	if (transcript) out.transcript = transcript;
	if (captions) out.captions = captions;
	if (annotation) out.annotation = annotation;
	if (pages.length) out.annotationPages = pages;
	if (Object.keys(tombs).length) out.pagesDeleted = tombs;
	if (cleared) out.annotationClearedAt = cleared;
	// A copy that kept writing is newer than both by a hair, so it goes up to Drive and repairs it there.
	if (changed) out.updatedAt = new Date(Date.parse(later(incoming.updatedAt, other.updatedAt)) + 1).toISOString();
	return out;
}

/**
 * What going from `before` to `after` removes without a mark: page ids with
 * writing on them, and whether the first page's text went.
 */
export function lostWriting(before, after) {
	const tombs = (after && after.pagesDeleted) || {};
	const kept = new Set(pagesOf(after).map((p) => p.id));
	const pages = pagesOf(before)
		.filter((p) => (p.body || "").trim() && !kept.has(p.id) && !tombs[p.id])
		.map((p) => p.id);
	const cleared = (after && after.annotationClearedAt) || "";
	const firstPage = !!((before && before.annotation) || "").trim() && !((after && after.annotation) || "").trim() && !(cleared && cleared >= ((before && before.updatedAt) || ""));
	return { pages, firstPage, any: pages.length > 0 || firstPage };
}

/**
 * An earlier copy ({ annotation, pages: [{ id, body, createdAt }] }) brought
 * back into `n`: a missing page comes back; one that has changed since comes
 * back as a new page beside it; the first page's text fills an empty first
 * page, or else comes back as a new page. Nothing on the note is written over.
 * `newId()` names the new pages. Returns { note, added } (pages added or filled).
 */
export function withCopyBack(n, copy, now, newId) {
	const pages = [...pagesOf(n)];
	const byId = new Map(pages.map((p) => [p.id, p]));
	const tombs = { ...((n && n.pagesDeleted) || {}) };
	let annotation = (n && n.annotation) || "";
	let added = 0;
	const addPage = (id, body, createdAt) => {
		pages.push({ id, body, createdAt: createdAt || now, updatedAt: now });
		delete tombs[id];
		added++;
	};
	const firstText = (copy && copy.annotation) || "";
	if (firstText.trim() && firstText !== annotation) {
		if (!annotation.trim()) {
			annotation = firstText;
			added++;
		} else if (!pages.some((p) => p.body === firstText)) addPage(newId(), firstText, now);
	}
	for (const p of (copy && copy.pages) || []) {
		if (!(p.body || "").trim() || p.id === FIRST_PAGE) continue;
		const cur = byId.get(p.id);
		if (!cur) addPage(p.id, p.body, p.createdAt);
		else if (cur.body !== p.body && !pages.some((x) => x.body === p.body)) addPage(newId(), p.body, now);
	}
	if (!added) return { note: n, added: 0 };
	const { annotationClearedAt, pagesDeleted, ...rest } = n;
	const note = { ...rest, updatedAt: now };
	if (annotation) note.annotation = annotation;
	if (pages.length) note.annotationPages = pages;
	if (Object.keys(tombs).length) note.pagesDeleted = tombs;
	return { note, added };
}
