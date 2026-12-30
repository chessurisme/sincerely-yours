// The pictures in a card's earlier versions. A picture is megabytes of text in
// a body, and each edit keeps the whole body as a version: a card of 26 photos
// edited 20 times held every photo 21 times. So a picture that is in the card
// as it is now, or in a newer version, is kept there only, and an older version
// just names it: `![…](data:image/kept,<name>)`. See docs/wiki/editor.md.
//
// The rule that keeps every photo safe: a named picture is always whole
// somewhere in the same card. `healVersions` sees to it at each write
// (models/db.js), so taking a photo off the card puts it back in the history.

const START = /data:image\/[a-z0-9.+-]{1,20};base64,/gi;
const PIXELS = /[A-Za-z0-9+/=]*/y;
const NAMED = /data:image\/kept,([a-z0-9]+-[a-z0-9]+)/g;
const named = (name) => `data:image/kept,${name}`;
/** A smaller one is left where it is. */
const MIN_CHARS = 2000;

/**
 * A picture's name: its length and a fingerprint (cyrb53) of every 7th letter
 * and all of the last 64. Reading every letter of 26 photos froze the page for
 * a third of a second. Pictures are packed data, so a changed one differs all
 * along; the little that could change in one spot (a PNG) also changes the sum
 * PNG keeps in its last letters.
 */
function nameOf(src) {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	const tail = Math.max(0, src.length - 64);
	for (let i = 0; i < src.length; i += i < tail ? 7 : 1) {
		const c = src.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return `${src.length.toString(36)}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** `body` with each whole picture passed through `fn(src)`. */
function eachWhole(body, fn) {
	if (!body || !body.includes("data:image/")) return body || "";
	const parts = [];
	let from = 0;
	START.lastIndex = 0;
	for (let m; (m = START.exec(body)); ) {
		PIXELS.lastIndex = START.lastIndex;
		PIXELS.test(body);
		const end = PIXELS.lastIndex;
		START.lastIndex = Math.max(end, START.lastIndex);
		if (end - m.index < MIN_CHARS) continue;
		const src = body.slice(m.index, end);
		const next = fn(src);
		if (next === src) continue;
		parts.push(body.slice(from, m.index), next);
		from = end;
	}
	return from ? parts.join("") + body.slice(from) : body;
}

const hasNamed = (body) => !!body && body.includes("data:image/kept,");
const texts = (note) => [note?.body, ...(note?.versions || []).map((v) => v.body)];

/** Every whole picture in these notes, by name. */
function poolOf(notes) {
	const pool = new Map();
	for (const note of notes)
		for (const text of texts(note))
			eachWhole(text, (src) => {
				const name = nameOf(src);
				if (!pool.has(name)) pool.set(name, src);
				return src;
			});
	return pool;
}

/** The versions with every picture named, none whole (to tell two versions apart, or join two histories). */
export const allNamed = (versions) => (versions || []).map((v) => ({ ...v, body: eachWhole(v.body, (src) => named(nameOf(src))) }));

/** `versions` of a card whose text is now `body`: each picture whole once, in the newest place it is in. */
export function packVersions(body, versions) {
	const seen = new Set();
	const look = (text) =>
		eachWhole(text, (src) => {
			const name = nameOf(src);
			if (seen.has(name)) return named(name);
			seen.add(name);
			return src;
		});
	look(body);
	return versions.map((v) => {
		const packed = look(v.body);
		return packed === v.body ? v : { ...v, body: packed };
	});
}

/** `note` with its history packed, or `note` itself when no photo is in it twice. */
export function packNote(note) {
	if (!Array.isArray(note?.versions) || !note.versions.some((v) => v?.body?.includes?.(";base64,"))) return note;
	const versions = packVersions(note.body, note.versions);
	return versions.every((v, i) => v === note.versions[i]) ? note : { ...note, versions };
}

const wholeIn = (body) => {
	const out = [];
	eachWhole(body, (src) => (out.push(src), src));
	return out;
};

/** Whether two copies of a card hold the same pictures in their text, over the same history. */
function samePictures(a, b) {
	if (a.versions !== b.versions && !(a.versions?.length === b.versions?.length && a.versions.every((v, i) => v.body === b.versions[i].body))) return false;
	if (a.body === b.body) return true;
	const mine = wholeIn(a.body);
	const theirs = wholeIn(b.body);
	return mine.length === theirs.length && mine.every((src, i) => src === theirs[i]);
}

/**
 * `note` with every picture its versions name whole somewhere in it. One that
 * just left the card is put back in the newest version that names it, from
 * `others`: the copies of the card it could have come from. `stored` is the
 * copy this one replaces. Returns `note` itself when nothing is missing.
 */
export function healVersions(note, others = [], stored = null) {
	if (!note?.versions?.some((v) => hasNamed(v.body))) return note;
	// Most saves change words only: the same pictures and the same history need no names worked out.
	if (stored && samePictures(note, stored)) return note;
	const mine = poolOf([note]);
	let spare = null;
	let changed = false;
	const versions = note.versions.map((v) => {
		if (!hasNamed(v.body)) return v;
		const body = v.body.replace(NAMED, (mark, name) => {
			if (mine.has(name)) return mark;
			spare = spare || poolOf(others);
			const src = spare.get(name);
			if (!src) return mark;
			mine.set(name, src);
			changed = true;
			return src;
		});
		return body === v.body ? v : { ...v, body };
	});
	return changed ? { ...note, versions } : note;
}

/** Both texts with each picture as "[picture-1]" (one word, so the compare never splits it), the same picture the same number. */
export function numberedPictures(...bodies) {
	const numbers = new Map();
	const number = (name) => {
		if (!numbers.has(name)) numbers.set(name, numbers.size + 1);
		return `#${numbers.get(name)}`;
	};
	return bodies.map((body) =>
		eachWhole(body, (src) => named(nameOf(src)))
			.replace(NAMED, (_, name) => number(name))
			.replace(/!\[[^\]]*\]\(#(\d+)[^)]*\)/g, "[picture-$1]"),
	);
}

/** One version's text with its pictures whole again, to read or to restore. */
export function wholeBody(note, version) {
	if (!hasNamed(version.body)) return version.body;
	const pool = poolOf([note]);
	return version.body.replace(NAMED, (mark, name) => pool.get(name) || mark);
}
