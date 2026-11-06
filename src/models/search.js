// Which notes match the search.
import { emotionNamed, MOOD_GROUPS, moodOf, MOODS } from "../config/emotions.js";
import { dayLabel } from "../utils/dates.js";
import { typeNamed } from "./card-types.js";
import { shortId } from "./note-links.js";
import { cardEmotions, feelingsVersion } from "./feelings.js";
import { cardType, DATA_IMAGE_RE } from "./note.js";
import { allNotesText } from "./annotation-pages.js";
import { withoutSpace } from "./space.js";

/**
 * The search, read once. "type:audio" asks for a kind of card
 * ("type:document" for PDFs, see typeNamed); "#word" asks for a tag, and a
 * tag with spaces is searched with dashes ("#rainy-days"). Every other word
 * is looked for on its own in the text, tags and summary, so "pie apple"
 * finds "apple pie". A "type:" still being typed ("type:aud") asks for
 * nothing yet; nor does a lone "#". "has:comment" (or highlight, note,
 * bookmark, file, link, pin, done) asks for cards that have one.
 * "mood:blue" (or yellow, green, red) asks for cards whose top emotions are
 * in that color; "mood:nostalgic" for cards that feel that way, with dashes
 * for spaces ("mood:burned-out"). A word on its own finds an emotion too.
 */
export function parseQuery(q) {
	const types = [];
	const tags = [];
	const words = [];
	const has = [];
	const moods = [];
	// Same Space ("space:…") isn't a word to look for: views/thread/space.js reads it.
	for (const word of withoutSpace(q).toLowerCase().split(/\s+/)) {
		if (!word || word === "#") continue;
		if (word.startsWith("has:")) {
			const what = HAS_ALIASES[word.slice(4)];
			if (what) has.push(what);
		} else if (word.startsWith("mood:")) {
			// Still being typed ("mood:nost"): a start of an emotion is enough.
			const what = word.slice(5).replace(/-/g, " ");
			if (what) moods.push(what);
		} else if (word.startsWith("type:")) {
			const type = typeNamed(word.slice(5));
			if (type) types.push(type);
		} else if (word.startsWith("#")) tags.push(word.slice(1));
		else words.push(word);
	}
	return { types, tags, words, has, moods };
}

/** Whether a card's emotions answer one "mood:": a color, a group (pleasant, high…), an emotion, or the start of one. */
function feels(emotions, mood) {
	if (MOODS[mood]) return emotions.some((e) => moodOf(e) === mood);
	if (MOOD_GROUPS[mood]) return emotions.some((e) => MOOD_GROUPS[mood].colors.includes(moodOf(e)));
	const exact = emotionNamed(mood);
	return emotions.some((e) => (exact ? e === exact : e.startsWith(mood)));
}

// What "has:" can ask for, by the words people type for it.
const HAS_ALIASES = {
	comment: "comment",
	comments: "comment",
	highlight: "highlight",
	highlights: "highlight",
	note: "note",
	notes: "note",
	bookmark: "bookmark",
	bookmarks: "bookmark",
	file: "file",
	files: "file",
	link: "link",
	links: "link",
	pin: "pin",
	pinned: "pin",
	done: "done",
};

const HAS = {
	comment: (n) => (n.comments || []).some((c) => c.from !== "app"),
	highlight: (n) => !!(n.highlights || []).length,
	note: (n) => !!allNotesText(n).trim(),
	bookmark: (n) => !!(n.bookmarks || []).length,
	file: (n) => !!(n.attachments || []).length,
	link: (n) => !!n.article,
	pin: (n) => !!n.pinnedAt,
	done: (n) => !!n.doneAt,
};

// What the search looks through in each note, made the first time the note
// is searched. A note changed is a new object, so what's kept here is always
// current for its note. Pictures kept in the text (data: links) are left out:
// they're long and nobody searches for them. The words the AI read in them
// (pictureText: a photo of handwriting, a screenshot) are searched.
const records = new WeakMap();

function record(n) {
	let r = records.get(n);
	// Feelings found since (models/feelings.js) are new words to search.
	if (r && r.fv === feelingsVersion()) return r;
	const files = (n.attachments || []).map((a) => a.name).join("\n");
	const comments = (n.comments || []).map((c) => c.text || "").join("\n");
	const emotions = cardEmotions(n);
	const card = n.article ? `${n.article.title}\n${n.article.source}\n${n.article.summary || ""}` : "";
	const body = (n.body || "").replace(DATA_IMAGE_RE, " ");
	r = {
		text: `${shortId(n)}\n${n.title || ""}\n${body}\n${allNotesText(n)}\n${comments}\n${files}\n${dayLabel(n.dayKey)}\n${(n.tags || []).join("\n")}\n${card}\n${n.pictureText || ""}\n${emotions.join("\n")}`.toLowerCase(),
		tags: (n.tags || []).map((t) => t.replace(/\s+/g, "-").toLowerCase()),
		emotions,
		fv: feelingsVersion(),
		type: undefined, // worked out when a search first asks for a kind
	};
	records.set(n, r);
	return r;
}

/** Whether a note matches a search read by parseQuery. The quick checks go first. */
export function matches(n, { types, tags, words, has = [], moods = [] }) {
	const r = record(n);
	for (const what of has) if (!HAS[what](n)) return false;
	for (const mood of moods) if (!feels(r.emotions, mood)) return false;
	// A tag matches from its start, so "#gro" finds "groceries" while it's typed.
	for (const tag of tags) if (!r.tags.some((t) => t.startsWith(tag))) return false;
	if (types.length) {
		if (r.type === undefined) r.type = cardType(n);
		if (types.some((t) => t !== r.type)) return false;
	}
	for (const word of words) if (!r.text.includes(word)) return false;
	return true;
}

/**
 * Whether every note matching `next` also matches `prev`: the search only
 * grew, the way it does while a word is typed. Then the next search need only
 * look through what the last one found.
 */
function narrows(prev, next) {
	return (
		(prev.has || []).every((h) => (next.has || []).includes(h)) &&
		// A color isn't the start of its emotions: only the same color narrows.
		(prev.moods || []).every((m) => (next.moods || []).some((n) => n === m || (!MOODS[m] && !MOODS[n] && n.startsWith(m)))) &&
		prev.types.every((t) => next.types.includes(t)) &&
		prev.tags.every((t) => next.tags.some((n) => n.startsWith(t))) &&
		prev.words.every((w) => next.words.some((n) => n.includes(w)))
	);
}

// ── Close matches ─────────────────────────────────────────────────────────
//
// When nothing has every word exactly, the search tries again forgiving a
// slip: a word of 4 letters or more may be one letter off (a letter missing,
// extra, changed or two swapped), one of 8 or more two letters off.

/** How many letters apart two words are, up to `max` (more is max + 1). */
export function editDistance(a, b, max = 2) {
	if (Math.abs(a.length - b.length) > max) return max + 1;
	if (a === b) return 0;
	// Three rows, kept between calls: a search checks thousands of words.
	const n = b.length + 1;
	if (rowA.length < n) [rowA, rowB, rowC] = [new Int32Array(n * 2), new Int32Array(n * 2), new Int32Array(n * 2)];
	let prev2 = rowA;
	let prev = rowB;
	let cur = rowC;
	for (let j = 0; j < n; j++) prev[j] = j;
	for (let i = 1; i <= a.length; i++) {
		cur[0] = i;
		let best = i;
		const ai = a.charCodeAt(i - 1);
		for (let j = 1; j < n; j++) {
			const bj = b.charCodeAt(j - 1);
			let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === bj ? 0 : 1));
			if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === bj) v = Math.min(v, prev2[j - 2] + 1);
			cur[j] = v;
			if (v < best) best = v;
		}
		if (best > max) return max + 1;
		[prev2, prev, cur] = [prev, cur, prev2];
	}
	return prev[b.length];
}
let rowA = new Int32Array(64);
let rowB = new Int32Array(64);
let rowC = new Int32Array(64);

const slack = (w) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

/** The words in a note (letters and numbers), worked out once. */
function wordsOf(r) {
	if (!r.words) r.words = new Set(r.text.match(/[\p{L}\p{N}]+/gu) || []);
	return r.words;
}

// Every word in every note, once each: a slip is checked against each word
// one time, not once for every note that has it. Kept while the notes stay
// the same; it also keeps the close words found for each word searched.
let vocab = null;

/** Whether the words kept are still those of `notes` (the same notes, none changed). */
const vocabFits = (notes) => !!vocab && vocab.fv === feelingsVersion() && vocab.notes.length === notes.length && vocab.notes.every((n, i) => n === notes[i]);

function vocabulary(notes) {
	if (vocabFits(notes)) return vocab;
	const all = new Set();
	for (const n of notes) for (const w of wordsOf(record(n))) all.add(w);
	vocab = { notes: notes.slice(), fv: feelingsVersion(), words: [...all], close: new Map() };
	return vocab;
}

/**
 * Gets close matches ready before they're needed: reads the notes' words a
 * few notes at a time while `timeLeft()` (ms) allows. True once all is ready.
 */
export function prepareSearch(notes, timeLeft = () => Infinity) {
	if (vocabFits(notes)) return true;
	for (const n of notes) {
		const r = record(n);
		if (r.words) continue;
		wordsOf(r);
		if (timeLeft() < 2) return false;
	}
	vocabulary(notes);
	return true;
}

/** The words in the notes close enough to `word`: a word, or the start of one ("recip" for "recipes"). */
function closeWords(v, word) {
	let found = v.close.get(word);
	if (found) return found;
	const max = slack(word);
	const len = word.length;
	found = new Set();
	for (const w of v.words) {
		// Too short to be close, even forgiving every slip.
		if (w.length < len - max) continue;
		if (editDistance(word, w, max) <= max || (w.length > len && editDistance(word, w.slice(0, len), max) <= max)) found.add(w);
	}
	if (v.close.size > 200) v.close.clear();
	v.close.set(word, found);
	return found;
}

function closeTo(r, word, close) {
	if (r.text.includes(word)) return true;
	if (!close || !close.size) return false;
	const own = wordsOf(r);
	// Look through whichever list is shorter.
	if (close.size < own.size) {
		for (const w of close) if (own.has(w)) return true;
	} else for (const w of own) if (close.has(w)) return true;
	return false;
}

function matchesClosely(n, query, close) {
	if (!matches(n, { ...query, words: [] })) return false;
	const r = record(n);
	return query.words.every((w, i) => closeTo(r, w, close[i]));
}

let fuzzy = false;
/** Whether the last search found only close matches (a spelling slip forgiven). */
export function lastSearchWasClose() {
	return fuzzy;
}

// The last search, to narrow from while typing goes on.
let last = null;

/** The notes that match `q`, as a new list in the same order. */
export function searchNotes(notes, q) {
	if (!q.trim()) {
		last = null;
		fuzzy = false;
		return notes.slice();
	}
	const query = parseQuery(q);
	// The same list of notes (a note added, changed or removed makes a new
	// list, or a longer one) and a search that only grew.
	const same = last && last.notes === notes && last.count === notes.length;
	const pool = same && narrows(last.query, query) ? last.found : notes;
	let found = pool.filter((n) => matches(n, query));
	fuzzy = false;
	if (!found.length && query.words.some((w) => slack(w))) {
		const v = vocabulary(notes);
		const close = query.words.map((w) => (slack(w) ? closeWords(v, w) : null));
		found = notes.filter((n) => matchesClosely(n, query, close));
		fuzzy = found.length > 0;
		// Close matches can't be narrowed from: the next search starts over.
		last = null;
		return found;
	}
	last = { notes, count: notes.length, query, found: found.slice() };
	return found;
}
