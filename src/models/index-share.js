// Sharing an Index with another account: packed into a file on one, unpacked
// as new cards and Indexes on the other. Pure rules, no storage or DOM: the
// file itself is services/index-share.js, the buttons controllers/index-share.js.
//
// A pack holds the Index, every section under it (Indexes inside it), and the
// cards they list. A card's notes (models/child-cards.js) go with it, and a
// note listed alone brings its card, so no note ever comes loose. Private
// cards stay home unless asked for. Unpacked, everything gets a new id, so the
// same file can be brought in twice, or into the account it came from, and
// never writes over a card that is already there.
import { normalizeIndexes } from "./index-rules.js";
import { hasPrivateTag } from "./private-cards.js";
import { normalizeNotes } from "./note-schema.js";

export const PACK_FORMAT = "sincerely-yours-index";
export const PACK_VERSION = 1;

/** The Index and every section under it, each once (a loop stops where it began). */
export function indexesUnder(indexes, rootId) {
	const byId = new Map(indexes.map((x) => [x.id, x]));
	const out = [];
	const seen = new Set();
	const walk = (id) => {
		const x = byId.get(id);
		if (!x || seen.has(id)) return;
		seen.add(id);
		out.push(x);
		for (const e of x.entries) if (e.kind === "index") walk(e.id);
	};
	walk(rootId);
	return out;
}

/**
 * What goes in the file for the Index `rootId`: { root, indexes, notes, privateLeft }.
 * `privateLeft` counts the private cards left out (none when `withPrivate`).
 */
export function packIndex({ rootId, indexes, notes, withPrivate = false }) {
	const tree = indexesUnder(indexes, rootId);
	if (!tree.length) return null;
	const byId = new Map(notes.map((n) => [n.id, n]));
	const kids = new Map();
	for (const n of notes) if (n.parentId && byId.has(n.parentId)) kids.set(n.parentId, [...(kids.get(n.parentId) || []), n]);
	// A note is private when its card is (models/private-cards.js: isPrivate).
	const cardOf = (n) => (n.parentId && byId.get(n.parentId)) || n;
	const privateCard = (n) => hasPrivateTag(n) || hasPrivateTag(cardOf(n));

	const picked = new Map();
	const left = new Set();
	const take = (n) => {
		if (picked.has(n.id) || left.has(n.id)) return;
		if (!withPrivate && privateCard(n)) return left.add(n.id);
		picked.set(n.id, n);
	};
	for (const x of tree) {
		for (const e of x.entries) {
			const n = e.kind === "note" && byId.get(e.id);
			if (!n) continue;
			// A note listed alone comes with its card; a card with all its notes.
			const card = cardOf(n);
			take(card);
			if (picked.has(card.id)) for (const k of kids.get(card.id) || []) take(k);
			if (card !== n) take(n);
		}
	}
	// Account-only marks stay home: where it was pinned, the day it comes back, and the boxes it was made from.
	const packNote = ({ pinnedAt: _p, backOn: _b, ...n }) => n;
	const packIndexOf = (x) => {
		const { pinnedAt, from: _f, about, follow, skip, ...rest } = x;
		const entries = rest.entries.filter((e) => (e.kind === "note" ? picked.has(e.id) : tree.some((y) => y.id === e.id)));
		const keepSkip = (skip || []).filter((id) => picked.has(id));
		// A box lives in one account only; a tag or a pattern means the same anywhere.
		const sharedAbout = about && !about.box ? about : null;
		return {
			...rest,
			entries,
			...(sharedAbout ? { about: sharedAbout, ...(follow ? { follow: true } : {}) } : {}),
			...(keepSkip.length ? { skip: keepSkip } : {}),
			// A section stays at the top of its Index; the Index itself is pinned only where the person pins it.
			...(pinnedAt && x.id !== rootId ? { pinnedAt } : {}),
		};
	};
	return { root: rootId, indexes: tree.map(packIndexOf), notes: [...picked.values()].map(packNote), privateLeft: left.size };
}

/** How many private cards the Index reaches (to ask before packing). */
export function privateUnder({ rootId, indexes, notes }) {
	return packIndex({ rootId, indexes, notes })?.privateLeft || 0;
}

/** The pack read back from a file: cleaned, or null when it is not one. */
export function readPack(data) {
	if (!data || data.format !== PACK_FORMAT || data.version !== PACK_VERSION || typeof data.root !== "string") return null;
	if (!Array.isArray(data.notes) || !Array.isArray(data.indexes) || data.notes.length > 100000 || data.indexes.length > 5000) return null;
	const indexes = normalizeIndexes(data.indexes);
	if (!indexes.some((x) => x.id === data.root)) return null;
	const notes = normalizeNotes(data.notes);
	return { root: data.root, indexes, notes, rejected: data.notes.length - notes.length };
}

const shortOf = (id) => id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase();
const LINK_RE = /(\\?\[\\?\[)((?:\\.|[^\\[\]\n])+?)(\\?\]\\?\])(?!\()/g;

/**
 * The pack as new things for this account: { root, indexes, notes, fileIds }.
 * Every card, Index and file gets a new id from `newId`; a card's place on its
 * card, its links to other cards in the pack ([[ID]]), and its files follow.
 * `fileIds` is old file id → new file id, for the bytes.
 */
export function unpackIndex(pack, { now = new Date().toISOString(), newId }) {
	const noteIds = new Map(pack.notes.map((n) => [n.id, newId()]));
	const indexIds = new Map(pack.indexes.map((x) => [x.id, newId()]));
	// [[3f2a9c1d]] (or a whole id) to a card in the pack points to its copy.
	const links = new Map();
	for (const [old, next] of noteIds) {
		links.set(old.toLowerCase(), shortOf(next));
		links.set(shortOf(old), shortOf(next));
	}
	const fileIds = new Map();
	for (const n of pack.notes) for (const a of n.attachments || []) if (!fileIds.has(a.id)) fileIds.set(a.id, a.id.length >= 16 ? newId() : a.id);
	const relink = (text) =>
		typeof text === "string"
			? text.replace(LINK_RE, (all, open, target, close) => {
					const to = links.get(target.replace(/\\(.)/g, "$1").trim().toLowerCase());
					return to ? `${open}${to}${close}` : all;
				})
			: text;
	// File ids are long and random, so every place a card names one (its
	// files, a table cell's #file- link, a post's pictures) is found as text.
	const refile = (n) => {
		let json = JSON.stringify(n);
		for (const [old, next] of fileIds) if (old !== next) json = json.split(old).join(next);
		return JSON.parse(json);
	};
	const notes = pack.notes.map((n) => {
		const out = refile({ ...n, id: noteIds.get(n.id), body: relink(n.body), ...(n.annotation ? { annotation: relink(n.annotation) } : {}) });
		if (n.parentId) {
			// Its card always comes with it (packIndex); a file made by hand may not have it.
			if (noteIds.has(n.parentId)) out.parentId = noteIds.get(n.parentId);
			else {
				delete out.parentId;
				delete out.childOrder;
			}
		}
		return { ...out, updatedAt: now };
	});
	const indexes = pack.indexes.map((x) => ({
		...x,
		id: indexIds.get(x.id),
		entries: x.entries
			.map((e) => ({ ...e, id: (e.kind === "note" ? noteIds : indexIds).get(e.id) }))
			.filter((e) => e.id),
		...(x.skip ? { skip: x.skip.map((id) => noteIds.get(id)).filter(Boolean) } : {}),
		updatedAt: now,
		// Brought in by the person: the Smart Indexer may follow it from now on.
		approvedAt: now,
	}));
	return { root: indexIds.get(pack.root), indexes, notes, fileIds };
}

/** "Trip to Hawaii.sy-index.zip": the Index's name, safe as a file name. */
export function packFileName(name) {
	const safe = String(name || "Index").replace(/[\\/:*?"<>|]+/g, " ").replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Index";
	return `${safe}.sy-index.zip`;
}
