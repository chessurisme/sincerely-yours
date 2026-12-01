// The backup on Google Drive, split into volumes.
//
// One file used to hold every card, so one changed card sent everything up
// again. Now the backup is a small file of prerequisites (your name, boxes,
// settings, the trash, what was deleted, and the list of volumes) and the
// cards themselves in volumes of VOLUME_SIZE: Volume I, Volume II, and so on.
// A sync sends up only the volumes whose cards changed, and brings down only
// the ones another device changed.
//
// Which card is in which volume is decided once and kept: a card stays in
// its volume for good, new cards go into the last volume until it is full,
// and a deleted card just leaves a space behind. (If cards moved down to
// fill spaces, one delete would change every volume after it.) When too
// much space has built up, the cards are dealt out afresh.
//
// No DOM and no Drive here (services/drive-sync.js does the sending), so
// this can be tested on its own.

export const VOLUME_SIZE = 50;
export const VOLUME_PREFIX = "sincerely-yours-volume-";

/** The Drive file a volume is kept in: "sincerely-yours-volume-0007.json". */
export const volumeFile = (n) => `${VOLUME_PREFIX}${String(n).padStart(4, "0")}.json`;

/** The volume a Drive file holds (0 when the name isn't a volume's). */
export function volumeNumber(name) {
	const m = new RegExp(`^${VOLUME_PREFIX}(\\d{1,6})\\.json$`).exec(name || "");
	return m ? Number(m[1]) : 0;
}

/** 7 → "VII", for a volume's name. */
export function roman(n) {
	if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
	const parts = [
		[1000, "M"],
		[900, "CM"],
		[500, "D"],
		[400, "CD"],
		[100, "C"],
		[90, "XC"],
		[50, "L"],
		[40, "XL"],
		[10, "X"],
		[9, "IX"],
		[5, "V"],
		[4, "IV"],
		[1, "I"],
	];
	let out = "";
	for (const [v, s] of parts)
		while (n >= v) {
			out += s;
			n -= v;
		}
	return out;
}

export const volumeName = (n) => `Volume ${roman(n)}`;

const oldestFirst = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

/**
 * Deals the notes into volumes.
 * @param {object[]} notes
 * @param {Record<string, number>} [known] The volume each card is in already
 *   (from Drive's list, or this device's last upload). A card keeps its
 *   volume while the volume has room for it.
 * @returns {Map<number, object[]>} Volume number → its cards, oldest first.
 *   Volumes are numbered from 1; an emptied one is left out.
 */
export function assignVolumes(notes, known = {}) {
	const out = new Map();
	const put = (n, note) => {
		if (!out.has(n)) out.set(n, []);
		out.get(n).push(note);
	};
	const fresh = [];
	for (const note of [...notes].sort(oldestFirst)) {
		const n = known[note.id];
		if (Number.isInteger(n) && n >= 1 && (out.get(n) || []).length < VOLUME_SIZE) put(n, note);
		else fresh.push(note);
	}
	// Too much space left behind by deletes: deal everything out again, full volumes in the order saved.
	const used = out.size ? Math.max(...out.keys()) : 0;
	const needed = Math.ceil(notes.length / VOLUME_SIZE);
	if (used > needed + Math.max(2, Math.ceil(needed / 2))) return assignVolumes(notes, {});
	// New cards: into the last volume while it has room, then new volumes.
	let last = used || 1;
	for (const note of fresh) {
		while ((out.get(last) || []).length >= VOLUME_SIZE) last++;
		put(last, note);
	}
	return new Map([...out].sort((a, b) => a[0] - b[0]));
}

/** { cardId: volume } for a set of volumes (what to keep for the next time). */
export function volumeMap(volumes) {
	const map = {};
	for (const [n, notes] of volumes) for (const note of notes) map[note.id] = n;
	return map;
}

// A quick fingerprint of text (cyrb53).
function hash(str, seed = 0) {
	let h1 = 0xdeadbeef ^ seed;
	let h2 = 0x41c6ce57 ^ seed;
	for (let i = 0; i < str.length; i++) {
		const ch = str.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 2654435761);
		h2 = Math.imul(h2 ^ ch, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// Each card's text as it goes into a volume, and its fingerprint, worked out
// once: a card changed is a new object, so what's kept is always current.
const sealed = new WeakMap();

/** A card as JSON, and how long that is. */
export function noteJson(note) {
	let s = sealed.get(note);
	if (!s) {
		const json = JSON.stringify(note);
		s = { json, bytes: json.length };
		sealed.set(note, s);
	}
	return s;
}

/** Whether a card's JSON is worked out already (so a caller can pause before the ones that aren't). */
export const hasNoteJson = (note) => sealed.has(note);

/**
 * A volume's fingerprint: changes when a card in it is edited, or when one
 * comes or goes, so an unchanged volume is never sent or fetched again.
 *
 * It reads each card the way a merge does (models/note-schema.js: wins): by
 * when it last changed, and whether it is still a link card. Not by its
 * every letter: the same card can be written out a little differently on two
 * devices (the order of its parts, say), and a fingerprint of the letters
 * would have the two sending the volume back and forth for ever.
 */
export function volumeRev(notes) {
	return hash(notes.map((n) => `${n.id}:${n.updatedAt || ""}:${n.article ? 1 : 0}`).join("|"), notes.length);
}

/** A volume's file, as text: { app, kind: "volume", n, notes }. */
export function volumeJson(signature, n, notes) {
	return `{"app":${JSON.stringify(signature)},"kind":"volume","n":${n},"notes":[${notes.map((note) => noteJson(note).json).join(",")}]}`;
}

/** The list of volumes kept in the prerequisites file: [{ n, ids, rev, bytes, seal? }] (seal: the lock it went up under). */
export function normalizeVolumeList(list) {
	if (!Array.isArray(list)) return null;
	const out = [];
	const seen = new Set();
	for (const v of list) {
		if (!v || !Number.isInteger(v.n) || v.n < 1 || seen.has(v.n) || !Array.isArray(v.ids)) continue;
		seen.add(v.n);
		out.push({ n: v.n, ids: v.ids.filter((id) => typeof id === "string"), rev: typeof v.rev === "string" ? v.rev : "", bytes: Number.isFinite(v.bytes) ? v.bytes : 0, ...(typeof v.digest === "string" && /^[0-9a-f]{64}$/.test(v.digest) ? { digest: v.digest } : {}), ...(typeof v.sum === "string" && /^[0-9a-f]{64}$/.test(v.sum) ? { sum: v.sum } : {}), ...(typeof v.fileId === "string" && /^[\w-]{1,200}$/.test(v.fileId) ? { fileId: v.fileId } : {}), ...(typeof v.seal === "string" && v.seal ? { seal: v.seal } : {}) });
	}
	return out.sort((a, b) => a.n - b.n);
}

/** { cardId: volume } as Drive's list says. */
export function listMap(list) {
	const map = {};
	for (const v of list || []) for (const id of v.ids) map[id] = v.n;
	return map;
}

/**
 * The first and last day of a volume's cards ("2025-03-02", "2025-06-18"),
 * for the Developer page; ["", ""] when it's empty.
 */
export function volumeSpan(notes) {
	if (!notes.length) return ["", ""];
	const days = notes.map((n) => (n.createdAt || "").slice(0, 10)).sort();
	return [days[0], days[days.length - 1]];
}
