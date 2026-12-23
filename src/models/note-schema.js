// Checking notes that come from Drive or an import, so only well-formed
// notes are kept.
//
// A link card is a note with an `article`: what was fetched from the link.
// Every note that comes from Drive or an import goes through this, so it
// must keep all of each kind's fields. A field it drops is gone on the other
// device, and a card that loses its `article` turns into a long written
// note made of the fetched text. Fields every kind has:
//   kind, source, license, url (the original), link (as typed), title,
//   description, image (data: or https:), fetchedAt, lang
// and by kind:
//   youtube   videoId
//   github    repo { owner, fullName, stars, forks, watchers, issues,
//             language, topics, homepage, branch, archived, fork, createdAt, pushedAt }
//   web       byline, publication, publishedAt, originalImage, coverSource
// Every card also has a `type` (models/card-types.js), the kind of thing it is;
// cards saved before types existed get theirs from their kind. Cards of the
// newer types keep their kind equal to their type, and carry:
//   via (api | firecrawl | page | file), provider, summary, plot (a book's
//   or film's, by Gemini), vibe[] (a few mood words by Gemini, for Same
//   Space), emotions[] (its top feelings from config/emotions.js, by
//   Gemini, for the search), pictures[]
//   and one object of details named after the type (DETAIL_KEYS); a
//   Substack Note keeps its author, text and pictures in `post`, and so does
//   a social post (models/social.js; its pictures as files, by fileId).
import { cleanEmotions } from "../config/emotions.js";
import { dayKey } from "../utils/dates.js";
import * as att from "./attachments.js";
import { normalizeCaptions } from "./captions.js";
import { CARD_TYPES } from "./card-types.js";
import { cleanBackOn } from "./come-back.js";
import { normalizeHighlights } from "./highlights.js";
import { normalizePin } from "./pins.js";
import { normalizeTags } from "./tags.js";
import { MAX_VERSIONS } from "./versions.js";
import { normalizePages, normalizeTombstones } from "./annotation-pages.js";
import { normalizeCanvas } from "./canvas.js";

export const CONTEXT_CHARS = 32;

// A comment marks a passage (`quote`), or a spot on a picture or PDF page
// (`pin`, models/pins.js); one the app left (a bump, see models/duplicates.js)
// has no passage, only its text.
function validComment(c) {
	if (c && c.from === "app") return typeof c.id === "string" && typeof c.text === "string" && typeof c.createdAt === "string";
	if (c && normalizePin(c.pin)) return typeof c.id === "string" && typeof c.createdAt === "string";
	return c && typeof c.id === "string" && typeof c.quote === "string" && c.quote && typeof c.createdAt === "string";
}

function normalizeComment(c) {
	const str = (v) => (typeof v === "string" ? v : "");
	const pin = normalizePin(c.pin);
	return {
		id: c.id,
		quote: pin ? "" : c.quote,
		...(pin ? { pin } : {}),
		prefix: str(c.prefix).slice(-CONTEXT_CHARS),
		suffix: str(c.suffix).slice(0, CONTEXT_CHARS),
		text: str(c.text),
		createdAt: c.createdAt,
		updatedAt: str(c.updatedAt) || c.createdAt,
		...(c.from === "app" ? { from: "app" } : {}),
	};
}

// What uid() (models/db.js) makes: a UUID, or "n-<time>-<random>". Anything
// else (a backup or synced copy someone edited) is turned away, since a note's
// id is written into the page's HTML and CSS selectors.
const SAFE_ID = /^[\w-]{1,100}$/;

function validNote(n) {
	return n && typeof n.id === "string" && SAFE_ID.test(n.id) && typeof n.body === "string" && typeof n.createdAt === "string" && Number.isFinite(Date.parse(n.createdAt)) && (n.updatedAt === undefined || Number.isFinite(Date.parse(n.updatedAt)));
}

/** Which kind of link card a stored article is, judged by its URL; null if none. */
function articleKind(a) {
	if (/^https:\/\/[a-z0-9-]+(\.m)?\.wikipedia\.org\//i.test(a.url)) return "wikipedia";
	if (/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(a.url)) return a.kind === "youtube" || !a.kind ? "youtube" : CARD_TYPES.includes(a.kind) ? a.kind : null;
	if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/i.test(a.url)) return a.kind === "web" ? "web" : "github";
	if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(a.url)) return null;
	if (a.kind === "web") return "web";
	return CARD_TYPES.includes(a.kind) ? a.kind : null;
}

const SOURCE_BY_KIND = { wikipedia: "Wikipedia", youtube: "YouTube", github: "GitHub" };
const TYPE_BY_KIND = { wikipedia: "article", youtube: "video", github: "repo", web: "article" };
// The details object each type keeps (its fields are checked when shown).
const DETAIL_KEYS = ["chat", "thread", "post", "media", "product", "music", "font", "slides", "recipe", "book", "movie", "page", "event", "place", "listing", "podcast", "app", "game", "course", "job", "paper", "design"];

/**
 * A card's details as plain JSON: strings, numbers, booleans, arrays and
 * objects only, cut down to sane sizes. Pictures and links in them are
 * checked where they're shown.
 */
function plainData(v, depth = 0) {
	if (typeof v === "string") return v.slice(0, 100000);
	if (typeof v === "number") return Number.isFinite(v) ? v : null;
	if (typeof v === "boolean" || v === null) return v;
	if (depth > 5) return null;
	if (Array.isArray(v)) return v.slice(0, 500).map((x) => plainData(x, depth + 1));
	if (typeof v === "object") {
		const out = {};
		for (const [k, x] of Object.entries(v).slice(0, 60)) if (x !== undefined && !/^__/.test(k)) out[k] = plainData(x, depth + 1);
		return out;
	}
	return null;
}

// The site a link is on, for a card's source line. articleKind lets through
// links `new URL` can't read ("https://a:b.c/"), and a throw here would stop
// the whole backup being read; so such a link keeps the words before its path.
function hostOf(url) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch (_) {
		return (/^https?:\/\/([^/?#]+)/i.exec(url)?.[1] || "").replace(/^www\./, "").slice(0, 120);
	}
}

// A page's own title often ends with the site's name: "Moon - Wikipedia". The card says where it's from already.
const WIKIPEDIA_SUFFIX = /\s+[-–—|:]\s*Wikipedia(?:,? the free encyclopedia)?\s*$/i;
/** A title without a trailing " - Wikipedia". */
export function withoutWikipediaSuffix(title) {
	return typeof title === "string" ? title.replace(WIKIPEDIA_SUFFIX, "") : title;
}

export function normalizeArticle(a, createdAt) {
	const kind = articleKind(a);
	if (!kind) return null;
	const type = CARD_TYPES.includes(a.type) ? a.type : TYPE_BY_KIND[kind] || kind;
	const str = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");
	const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
	const date = (v) => (typeof v === "string" && !isNaN(Date.parse(v)) ? v : "");
	const imageSrc = (v) => (typeof v === "string" && /^(?:data:image\/|https:\/\/)/i.test(v) ? v : "");
	const out = {
		kind,
		type,
		source: SOURCE_BY_KIND[kind] || str(a.source, 120) || hostOf(a.url),
		license: kind === "wikipedia" ? "CC BY-SA 4.0" : kind === "youtube" ? "" : str(a.license, 120),
		url: a.url,
		link: typeof a.link === "string" ? a.link : a.url,
		lang: str(a.lang, 12) || (kind === "wikipedia" ? "en" : ""),
		title: withoutWikipediaSuffix(str(a.title, 500)),
		description: str(a.description),
		image: imageSrc(a.image),
		fetchedAt: date(a.fetchedAt) || createdAt,
	};
	if (kind === "youtube" && /^[\w-]{11}$/.test(a.videoId || "")) out.videoId = a.videoId;
	if (kind === "github" && a.repo && typeof a.repo === "object") {
		const r = a.repo;
		out.repo = {
			owner: str(r.owner, 100),
			fullName: str(r.fullName, 200),
			stars: num(r.stars),
			forks: num(r.forks),
			...(Number.isFinite(r.watchers) ? { watchers: num(r.watchers) } : {}),
			issues: num(r.issues),
			language: str(r.language, 60),
			topics: Array.isArray(r.topics) ? r.topics.filter((t) => typeof t === "string").slice(0, 30) : [],
			homepage: /^https?:\/\//i.test(r.homepage || "") ? str(r.homepage, 500) : "",
			branch: str(r.branch, 200),
			archived: r.archived === true,
			fork: r.fork === true,
			createdAt: date(r.createdAt) || out.fetchedAt,
			pushedAt: date(r.pushedAt) || out.fetchedAt,
		};
	}
	if (kind === "github" && out.repo) out.repo.host = a.repo.host === "Bitbucket" ? "Bitbucket" : "GitHub";
	if (kind !== "wikipedia" && kind !== "youtube" && kind !== "github") {
		if (str(a.byline, 200)) out.byline = str(a.byline, 200);
		if (str(a.publication, 200)) out.publication = str(a.publication, 200);
		if (date(a.publishedAt)) out.publishedAt = a.publishedAt;
		if (typeof a.originalImage === "string") out.originalImage = imageSrc(a.originalImage);
		if (/^https:\/\//i.test(a.coverSource || "")) out.coverSource = a.coverSource;
	}
	if (["api", "firecrawl", "page", "file", "link", "saved-page"].includes(a.via)) out.via = a.via;
	if (str(a.provider, 60)) out.provider = str(a.provider, 60);
	if (str(a.summary, 2000)) out.summary = str(a.summary, 2000);
	// A music card's summary was written from its lyrics (models/lyrics-for-ai.js), so it isn't asked again.
	if (a.lyricsRead === true && out.summary) out.lyricsRead = true;
	// A summary the person wrote over is theirs: the AI never writes it again unasked.
	if (a.summaryByHand === true && out.summary) out.summaryByHand = true;
	// The facts the AI found on the card's own text ("Author: …"); an empty list means none were found.
	if (Array.isArray(a.facts)) out.facts = a.facts.filter((f) => typeof f === "string" && f.trim()).map((f) => f.replace(/\s+/g, " ").trim().slice(0, 120)).slice(0, 6);
	if (str(a.plot, 4000)) out.plot = str(a.plot, 4000);
	// The line under an article's title, written by the AI (api/summarize.js).
	if (str(a.hook, 240)) out.hook = str(a.hook, 240);
	if (Array.isArray(a.vibe)) {
		const vibe = a.vibe.filter((w) => typeof w === "string" && w.trim()).map((w) => w.trim().toLowerCase().slice(0, 30)).slice(0, 5);
		if (vibe.length) out.vibe = vibe;
	}
	const emotions = cleanEmotions(a.emotions);
	if (emotions.length) out.emotions = emotions;
	if (Array.isArray(a.pictures)) {
		const pics = a.pictures.filter((p) => typeof p === "string" && /^https:\/\//i.test(p)).slice(0, 60);
		if (pics.length) out.pictures = pics;
	}
	for (const k of DETAIL_KEYS) if (a[k] && typeof a[k] === "object") out[k] = plainData(a[k]);
	// A Bitbucket repository keeps its details like a GitHub one (checked when shown).
	if (kind === "repo" && a.repo && typeof a.repo === "object") out.repo = { ...plainData(a.repo), host: ["GitLab", "Gist"].includes(a.repo.host) ? a.repo.host : "Bitbucket" };
	return out;
}

/**
 * Whether `a` should replace `b` when the same note is on both sides of a
 * merge: the newer edit wins. On a tie, the copy that is still a link card
 * wins, so a copy that lost its card details (synced by a version that
 * dropped them) is repaired from one that kept them.
 */
export function wins(a, b) {
	const at = a.updatedAt || "";
	const bt = b.updatedAt || "";
	if (at !== bt) return at > bt;
	return !!a.article && !b.article;
}

/** A PDF's Markdown, page by page: { pages: [{ page, markdown }], at }, or null. */
function normalizePdfText(t) {
	if (!t || typeof t !== "object" || !Array.isArray(t.pages)) return null;
	const pages = t.pages
		.filter((p) => p && Number.isInteger(p.page) && p.page > 0 && typeof p.markdown === "string")
		.slice(0, 5000)
		.map((p) => ({ page: p.page, markdown: p.markdown.slice(0, 200000) }));
	if (!pages.length) return null;
	return { pages, at: typeof t.at === "string" && !isNaN(Date.parse(t.at)) ? t.at : "" };
}

/**
 * A video's transcript, shown under it in the reader (views/reader/transcript.js):
 * { cues: [{ start, end, text }], from: "YouTube" | "file", lang, name, auto, at },
 * or null. `name` is the subtitle file's name, or the track's language; `at`
 * when it was loaded, so a sync keeps the newer one (models/note-guard.js).
 */
export function normalizeTranscript(t) {
	if (!t || typeof t !== "object" || !Array.isArray(t.cues)) return null;
	const cues = t.cues
		.filter((c) => c && Number.isFinite(c.start) && c.start >= 0 && typeof c.text === "string" && c.text.trim())
		.slice(0, 8000)
		.map((c) => ({ start: Math.round(c.start * 1000) / 1000, end: Math.round((Number.isFinite(c.end) && c.end >= c.start ? c.end : c.start) * 1000) / 1000, text: c.text.trim().slice(0, 600) }));
	if (!cues.length) return null;
	return {
		cues,
		from: t.from === "YouTube" ? "YouTube" : "file",
		...(typeof t.lang === "string" && /^[\w-]{1,20}$/.test(t.lang) ? { lang: t.lang } : {}),
		...(typeof t.name === "string" && t.name.trim() ? { name: t.name.trim().slice(0, 120) } : {}),
		...(t.auto === true ? { auto: true } : {}),
		...(typeof t.at === "string" && !isNaN(Date.parse(t.at)) ? { at: t.at } : {}),
	};
}

export function normalizeNotes(arr) {
	return arr.filter(validNote).map((n) => ({
		id: n.id,
		title: typeof n.title === "string" ? (n.article ? withoutWikipediaSuffix(n.title) : n.title) : "",
		body: n.body,
		createdAt: new Date(n.createdAt).toISOString(),
		updatedAt: new Date(n.updatedAt || n.createdAt).toISOString(),
		dayKey: dayKey(new Date(n.createdAt)),
		...(typeof n.annotation === "string" && n.annotation ? { annotation: n.annotation } : {}),
		// The reader's notes past the first page (models/annotation-pages.js).
		...(normalizePages(n.annotationPages).length ? { annotationPages: normalizePages(n.annotationPages) } : {}),
		// Marks of writing removed on purpose, so a sync keeps it removed (models/note-guard.js).
		...(Object.keys(normalizeTombstones(n.pagesDeleted)).length ? { pagesDeleted: normalizeTombstones(n.pagesDeleted) } : {}),
		...(typeof n.annotationClearedAt === "string" && !isNaN(Date.parse(n.annotationClearedAt)) ? { annotationClearedAt: n.annotationClearedAt } : {}),
		...(typeof n.editedAt === "string" ? { editedAt: n.editedAt } : {}),
		...(normalizeHighlights(n.highlights).length ? { highlights: normalizeHighlights(n.highlights) } : {}),
		...(Array.isArray(n.comments) && n.comments.some(validComment) ? { comments: n.comments.filter(validComment).map(normalizeComment) } : {}),
		...(Array.isArray(n.bookmarks) && n.bookmarks.some((b) => validComment(b) && b.quote)
			? { bookmarks: n.bookmarks.filter((b) => validComment(b) && b.quote).map(({ id, quote, prefix, suffix, createdAt }) => normalizeComment({ id, quote, prefix, suffix, createdAt })).map(({ text, updatedAt, ...b }) => b) }
			: {}),
		...(normalizeTags(n.tags).length ? { tags: normalizeTags(n.tags) } : {}),
		...(Number.isInteger(n.firecrawlTries) && n.firecrawlTries > 0 ? { firecrawlTries: Math.min(n.firecrawlTries, 9) } : {}),
		...(n.linkChecked === true ? { linkChecked: true } : {}),
		// Why the link couldn't be read, in a few plain words (shown on the card).
		...(n.linkChecked === true && typeof n.linkReason === "string" && n.linkReason ? { linkReason: n.linkReason.slice(0, 120) } : {}),
		...(n.sortChecked === true ? { sortChecked: true } : {}),
		// A note on another card (models/child-cards.js): the card it sits on, and its place there.
		...(typeof n.parentId === "string" && n.parentId && n.parentId !== n.id ? { parentId: n.parentId.slice(0, 64), ...(Number.isFinite(n.childOrder) ? { childOrder: n.childOrder } : {}) } : {}),
		// When it last went onto a card, off one, or to a new place there (child-cards.js: keepPlace).
		...(typeof n.placedAt === "string" && !isNaN(Date.parse(n.placedAt)) ? { placedAt: n.placedAt } : {}),
		// Pinned to the cork board on home (models/board.js), and when.
		...(typeof n.pinnedAt === "string" && n.pinnedAt ? { pinnedAt: n.pinnedAt } : {}),
		// The day it comes back to Home (models/come-back.js).
		...(cleanBackOn(n.backOn) ? { backOn: n.backOn } : {}),
		// "Already read / watched / bought" (the reader's CTA), and when.
		...(typeof n.doneAt === "string" && n.doneAt ? { doneAt: n.doneAt } : {}),
		// Feelings the person set by hand (the reader's Feelings row): they win over
		// the AI's, and an empty list means "none". Words from config/emotions.js.
		...(Array.isArray(n.feelings) ? { feelings: cleanEmotions(n.feelings) } : {}),
		// A note's summary (its Send to AI, services/fill-card.js; a link card's is
		// article.summary), and whether the person wrote it over (then the AI leaves it).
		...(!n.article && typeof n.summary === "string" && n.summary.trim() ? { summary: n.summary.trim().slice(0, 2000), ...(n.summaryByHand === true ? { summaryByHand: true } : {}) } : {}),
		// Never sent to the AI (the lock in its metadata's AI button).
		...(n.aiLocked === true ? { aiLocked: true } : {}),
		// A song's or recording's lyrics, written by the user.
		...(typeof n.lyrics === "string" && n.lyrics.trim() ? { lyrics: n.lyrics.slice(0, 20000) } : {}),
		// Where they came from, when not the user: "LRCLIB" (services/lyrics.js), credited under them.
		...(typeof n.lyrics === "string" && n.lyrics.trim() && n.lyricsFrom === "LRCLIB" ? { lyricsFrom: "LRCLIB" } : {}),
		// The same lyrics timed (LRC, from LRCLIB), so the Lyrics tab can follow the song as it plays.
		...(typeof n.lyrics === "string" && n.lyrics.trim() && typeof n.lyricsSynced === "string" && n.lyricsSynced.trim() ? { lyricsSynced: n.lyricsSynced.slice(0, 40000) } : {}),
		// A video's transcript, from YouTube or a subtitle file the user loaded.
		...(normalizeTranscript(n.transcript) ? { transcript: normalizeTranscript(n.transcript) } : {}),
		// A PDF card's pages as Markdown, read by Marker (views/reader/pdf-text.js).
		...(normalizePdfText(n.pdfText) ? { pdfText: normalizePdfText(n.pdfText) } : {}),
		// The words read in its pictures by the AI (handwriting too), for the
		// search, and which pictures they were read from.
		...(typeof n.pictureText === "string" && n.pictureText.trim() ? { pictureText: n.pictureText.slice(0, 20000) } : {}),
		...(typeof n.pictureTextFor === "string" && n.pictureTextFor ? { pictureTextFor: n.pictureTextFor.slice(0, 64) } : {}),
		// One sentence for each of its pictures, by the AI or by hand (models/captions.js).
		...(normalizeCaptions(n.captions) ? { captions: normalizeCaptions(n.captions) } : {}),
		...(typeof n.from === "string" && n.from ? { from: n.from, ...(n.fromNotes === true ? { fromNotes: true } : {}) } : {}),
		// A canvas card's board, page by page (models/canvas.js).
		...(normalizeCanvas(n.canvas) ? { canvas: normalizeCanvas(n.canvas) } : {}),
		...(att.normalizeAttachments(n.attachments).length ? { attachments: att.normalizeAttachments(n.attachments) } : {}),
		...(n.article && typeof n.article === "object" && typeof n.article.url === "string" && normalizeArticle(n.article, n.createdAt)
			? { article: normalizeArticle(n.article, n.createdAt) }
			: {}),
		...(Array.isArray(n.versions)
			? {
					versions: n.versions
						.filter((v) => v && typeof v.body === "string" && typeof v.savedAt === "string")
						.map((v) => ({ title: typeof v.title === "string" ? v.title : "", body: v.body, savedAt: v.savedAt }))
						.slice(0, MAX_VERSIONS),
				}
			: {}),
	}));
}
