// Which notes match the search.
import { emotionNamed, MOOD_GROUPS, moodOf, MOODS } from "../config/emotions.js";
import { dayKey, dayLabel } from "../utils/dates.js";
import { findColors } from "../utils/colors.js";
import { colorNamed, hasColor, inRange, plainColor, pullPlainDates, rgbOf, whenRange } from "./search-when.js";
import { pictureColorsOf, pictureColorsVersion } from "./picture-colors.js";
import { state } from "./state.js";
import { typeNamed } from "./card-types.js";
import { shortId } from "./note-links.js";
import { cardEmotions, feelingsVersion } from "./feelings.js";
import { cardType } from "./note.js";
import { withoutDataImages } from "../utils/data-images.js";
import { allNotesText } from "./annotation-pages.js";
import { captionOf } from "./captions.js";
import { pictureSources, withoutSpace } from "./space.js";
import { cardsUnder } from "./index-rules.js";
import { asksForPrivate, isPrivate, shownCards, withoutPrivate } from "./private-cards.js";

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
 *
 * And the finer parts (models/search-when.js has the dates and colors):
 *   on:2026-11  on:last-week  before:2026  after:yesterday  since:3m
 *     when it was saved; "last week" or "yesterday" written plainly work too
 *   color:red  color:#cc5500   a palette (or a color in a note) of that color
 *   from:nytimes  (or site:)   where a link is from
 *   by:author                  who wrote it
 *   in:index-name              cards in that Index, its sections too
 *   is:done  is:unread  is:pinned  is:link  is:mine  is:untagged  is:unlisted (in no Index)
 *   is:private                 cards tagged private, nsfw or hidden (models/private-cards.js);
 *                              they show in no other search unless it names one of those words
 *   title:word                 only in the title
 *   "two words"                the words together, in that order
 *   -word                      cards without it
 */
export function parseQuery(q, now = new Date()) {
	const types = [];
	const tags = [];
	const words = [];
	const has = [];
	const moods = [];
	const not = [];
	const dates = []; // { range, words? }
	const colors = [];
	const sources = [];
	const by = [];
	const lists = []; // names of Indexes
	const is = [];
	const titles = [];
	const hues = []; // a word that also names a color: { word, want }
	// Same Space ("space:…") isn't a word to look for: views/thread/space.js reads it.
	// Dates written plainly ("last week") come out first: they're two words.
	const plain = pullPlainDates(withoutSpace(q).toLowerCase(), now);
	for (const d of plain.found) dates.push(d);
	// A phrase in quotes is one word to find, spaces and all.
	for (const raw of plain.rest.match(/-?"[^"]+"|\S+/g) || []) {
		const minus = raw.length > 1 && raw.startsWith("-") && !/^-+$/.test(raw);
		const word = (minus ? raw.slice(1) : raw).replace(/^"|"$/g, "").trim();
		if (!word || word === "#") continue;
		if (minus) {
			not.push(word.replace(/^#/, ""));
			continue;
		}
		const colon = word.indexOf(":");
		const op = colon > 0 ? word.slice(0, colon) : "";
		const arg = colon > 0 ? word.slice(colon + 1) : "";
		if (op === "has") {
			const what = HAS_ALIASES[arg];
			if (what) has.push(what);
		} else if (op === "mood") {
			// Still being typed ("mood:nost"): a start of an emotion is enough.
			const what = arg.replace(/-/g, " ");
			if (what) moods.push(what);
		} else if (op === "type") {
			const type = typeNamed(arg);
			if (type) types.push(type);
		} else if (WHEN_OPS[op]) {
			// Still being typed ("on:nov"): asks for nothing yet.
			const range = whenRange(WHEN_OPS[op], arg, now);
			if (range) dates.push({ range });
		} else if (op === "color" || op === "colour") {
			const want = colorNamed(arg);
			if (want) colors.push(want);
		} else if (op === "from" || op === "site" || op === "source") {
			if (arg) sources.push(arg);
		} else if (op === "by" || op === "author") {
			if (arg) by.push(arg.replace(/-/g, " "));
		} else if (op === "in" || op === "index" || op === "box" || op === "shelf") {
			if (arg) lists.push(arg.replace(/-/g, " "));
		} else if (op === "is") {
			const what = IS_ALIASES[arg];
			if (what) is.push(what);
		} else if (op === "title") {
			if (arg) titles.push(arg.replace(/-/g, " "));
		} else if (op === "tag") {
			if (arg) tags.push(arg);
		} else if (word.startsWith("#")) tags.push(word.slice(1));
		// "blue", "navy": the cards that say it, and the pictures of that color.
		else if (plainColor(word)) hues.push({ word, want: plainColor(word) });
		else words.push(word);
	}
	return { types, tags, words, has, moods, not, dates, colors, sources, by, lists, is, titles, hues };
}

// The words that ask for a date, and what each means (models/search-when.js).
const WHEN_OPS = { on: "on", date: "on", saved: "on", when: "on", before: "before", until: "before", after: "after", since: "since" };

// What "is:" can ask for.
const IS_ALIASES = { done: "done", read: "done", watched: "done", finished: "done", unread: "todo", todo: "todo", undone: "todo", pinned: "pinned", pin: "pinned", link: "link", links: "link", saved: "link", note: "mine", notes: "mine", mine: "mine", written: "mine", untagged: "untagged", tagged: "tagged", listed: "listed", unlisted: "unlisted", boxed: "listed", unboxed: "unlisted", private: "private", hidden: "private", nsfw: "private" };

// The Indexes with every card they reach, their sections' too: made once for
// each state.indexes (a new array on every change), not once a card.
let reached = { indexes: null, list: [], all: new Set() };
function indexReach() {
	if (reached.indexes === state.indexes) return reached;
	const list = state.indexes.map((x) => ({ name: x.name.toLowerCase().replace(/-/g, " "), cards: cardsUnder(state.indexes, x.id) }));
	reached = { indexes: state.indexes, list, all: new Set(list.flatMap((x) => [...x.cards])) };
	return reached;
}
const inAnyIndex = (n) => indexReach().all.has(n.id);

const IS = {
	done: (n) => !!n.doneAt,
	todo: (n) => !!n.article && !n.doneAt,
	pinned: (n) => !!n.pinnedAt,
	link: (n) => !!n.article,
	mine: (n) => !n.article,
	untagged: (n) => !(n.tags || []).length,
	tagged: (n) => !!(n.tags || []).length,
	listed: inAnyIndex,
	private: isPrivate,
	unlisted: (n) => !inAnyIndex(n),
};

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
// (pictureText: a photo of handwriting, a screenshot) and their captions are searched.
const records = new WeakMap();

/** The captions of the pictures still on a card. */
const captionWords = (n) => (n.captions ? pictureSources(n).map((src) => captionOf(n, src)?.text || "").join("\n") : "");

function record(n) {
	let r = records.get(n);
	// Feelings found since (models/feelings.js) are new words to search.
	if (r && r.fv === feelingsVersion()) {
		// Colors found in pictures since change only the card's colors. They
		// come in a card at a time while a search is being typed; building
		// every card's text again for each one (pictures cut out of hundreds
		// of KB of text) made those searches slow.
		if (r.pv !== pictureColorsVersion()) {
			r.colors = undefined;
			r.pv = pictureColorsVersion();
		}
		return r;
	}
	const files = (n.attachments || []).map((a) => a.name).join("\n");
	const comments = (n.comments || []).map((c) => c.text || "").join("\n");
	const emotions = cardEmotions(n);
	const card = n.article ? `${n.article.title}\n${n.article.source}\n${n.article.summary || ""}` : n.summary || "";
	const body = withoutDataImages(n.body || "");
	r = {
		text: `${shortId(n)}\n${n.title || ""}\n${body}\n${allNotesText(n)}\n${comments}\n${files}\n${dayLabel(n.dayKey)}\n${(n.tags || []).join("\n")}\n${card}\n${n.pictureText || ""}\n${captionWords(n)}\n${emotions.join("\n")}`.toLowerCase(),
		tags: (n.tags || []).map((t) => t.replace(/\s+/g, "-").toLowerCase()),
		emotions,
		title: `${n.title || ""}\n${n.article ? n.article.title || "" : ""}`.toLowerCase(),
		source: n.article ? `${n.article.source || ""}\n${n.article.url || ""}\n${n.article.publication || ""}\n${n.article.provider || ""}`.toLowerCase() : "",
		by: n.article ? `${n.article.byline || ""}\n${((n.article.book && n.article.book.authors) || []).join("\n")}`.toLowerCase() : "",
		// The day it was saved, and the day it's filed under (they differ when its date was changed).
		days: [n.createdAt ? dayKey(new Date(n.createdAt)) : "", n.dayKey || ""].filter(Boolean),
		plain: body, // the text without its pictures, for the colors written in it
		colors: undefined, // worked out when a search first asks for a color
		fv: feelingsVersion(),
		pv: pictureColorsVersion(), // colors found in pictures since are new things to find
		type: undefined, // worked out when a search first asks for a kind
	};
	records.set(n, r);
	return r;
}

/** A card's colors as [r, g, b] each: those written on it (a palette, colors in a note), and its picture's main ones. */
function colorsOf(n, r) {
	if (r.colors === undefined) r.colors = [...findColors(r.plain).map((c) => rgbOf(c.css)).filter(Boolean), ...pictureColorsOf(n)];
	return r.colors;
}

// A "color:" that names one of the mood meter's colors also finds cards that feel that color.
const feelsColor = (r, want) => !!want.name && !!MOODS[want.name] && r.emotions.some((e) => moodOf(e) === want.name);

// The parts of a search that either stay the same or start it over (no narrowing from them).
const fixedParts = (q) => JSON.stringify([q.not || [], q.dates || [], q.colors || [], q.sources || [], q.by || [], q.lists || [], q.is || [], q.titles || [], (q.hues || []).map((h) => h.word)]);

/** Whether a note matches a search read by parseQuery. The quick checks go first. */
export function matches(n, { types, tags, words, has = [], moods = [], not = [], dates = [], colors = [], sources = [], by = [], lists = [], is = [], titles = [], hues = [] }) {
	const r = record(n);
	for (const what of has) if (!HAS[what](n)) return false;
	for (const what of is) if (!IS[what](n)) return false;
	// A date written plainly ("last week") also finds cards that say those words.
	for (const d of dates) if (!r.days.some((k) => inRange(k, d.range)) && !(d.words && r.text.includes(d.words))) return false;
	for (const s of sources) if (!r.source.includes(s)) return false;
	for (const b of by) if (!r.by.includes(b)) return false;
	for (const t of titles) if (!r.title.includes(t)) return false;
	for (const name of lists) if (!indexReach().list.some((x) => x.name.includes(name) && x.cards.has(n.id))) return false;
	for (const want of colors) if (!hasColor(colorsOf(n, r), want) && !feelsColor(r, want)) return false;
	for (const word of not) if (r.text.includes(word)) return false;
	for (const h of hues) if (!r.text.includes(h.word) && !hasColor(colorsOf(n, r), h.want)) return false;
	for (const mood of moods) if (!feels(r.emotions, mood)) return false;
	// A tag matches from its start, so "#gro" finds "groceries" while it's typed.
	for (const tag of tags) if (!r.tags.some((t) => t.startsWith(tag))) return false;
	if (types.length) {
		if (r.type === undefined) r.type = cardType(n);
		// A series is a kind of film to a search: "type:movie" finds both. A TED talk is a kind of video.
		if (types.some((t) => t !== r.type && !(t === "movies" && r.type === "tv") && !(t === "video" && r.type === "ted"))) return false;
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
		fixedParts(prev) === fixedParts(next) &&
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
	const letters = new Set();
	for (const word of all) for (const letter of word) letters.add(letter);
	vocab = { notes: notes.slice(), fv: feelingsVersion(), words: [...all], letters, close: new Map() };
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
	// Every letter absent from the whole vocabulary needs at least one edit.
	// If even that lower bound is too large, no candidate can be close.
	if (v.close.size > 200) v.close.clear();
	let absent = 0;
	for (const letter of word) if (!v.letters.has(letter) && ++absent > max) { v.close.set(word, found); return found; }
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

/**
 * The cards in `notes` that `q` finds, by the very rules of the Cards search,
 * spelling slips forgiven the same way (when nothing matches as typed). For
 * searches over part of the cards, like an Index: `all` is every
 * card, whose words the forgiving reads from. Leaves the Cards search's own
 * narrowing alone. `q` is the typed search, or one parseQuery has read.
 */
export function notesMatching(notes, q, all = notes) {
	// With nothing typed, notes on a card stay on their card (models/child-cards.js); a search finds them.
	if (typeof q === "string" && !q.trim()) return shownCards(notes).slice();
	const query = typeof q === "string" ? parseQuery(q) : q;
	// Private cards only when the search asks for them (models/private-cards.js).
	if (!asksForPrivate(query)) notes = withoutPrivate(notes);
	const found = notes.filter((n) => matches(n, query));
	if (found.length || !query.words.some((w) => slack(w))) return found;
	const v = vocabulary(all);
	const close = query.words.map((w) => (slack(w) ? closeWords(v, w) : null));
	return notes.filter((n) => matchesClosely(n, query, close));
}

// The last search, to narrow from while typing goes on.
let last = null;

/** The notes that match `q`, as a new list in the same order. */
export function searchNotes(notes, q) {
	if (!q.trim()) {
		last = null;
		fuzzy = false;
		return shownCards(notes).slice();
	}
	const query = parseQuery(q);
	// Private cards only when the search asks for them (models/private-cards.js).
	if (!asksForPrivate(query)) notes = withoutPrivate(notes);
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
