// The app's side of /api/summarize: Gemini writes each new link card's
// summary and tags in English (and a book's or film's plot). Then the card
// keeps only what's worth keeping: a product, book, film, picture or
// carousel drops its long description, since the summary says it better.
// When Gemini can't be asked, the card keeps its description as it was.
//   - Only links saved after this device first ran it (summariesSince).
//   - One at a time, at most DAILY a day on this device.
//   - When the server says it's busy or over the free limit, it rests
//     (pausedUntil) and cards keep their descriptions in the meantime.
// Cards summarized are counted per day and month for the Usage page.
import { cleanEmotions } from "../../config/emotions.js";
import { answerOf, logAiCall } from "../../models/ai-history.js";
import { db } from "../../models/db.js";
import { picturesMayGo } from "../ai-gate.js";
import { MAX_LYRICS } from "../../models/lyrics-for-ai.js";
import { withoutPrivateTags } from "../../models/private-cards.js";

export const DAILY = 100;

// Cards whose description gives way to the summary.
const TRIMMED = ["product", "book", "movies", "image", "carousel"];
// ...and of those, the ones whose `description` is long text, not a short line of details.
const LONG_DESCRIPTION = ["product", "image", "carousel"];
const MAX_TEXT = 12000;
const PICTURE_SIDE = 768;
const HISTORY_SIDE = 160; // the small copy of a sent picture kept in the "Sent to AI" history

let since = null;

/** When this device started summarizing cards (set the first time it's asked). */
export async function summariesSince() {
	if (since) return since;
	since = await db.getSetting("summariesSince");
	if (!since) {
		since = new Date().toISOString();
		await db.setSetting("summariesSince", since);
	}
	return since;
}

/** Whether a note's card may be summarized: a link saved since then. */
export async function maySummarize(note) {
	return !!note && (note.createdAt || "") >= (await summariesSince());
}

const today = () => new Date().toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);

/** This device's summaries: { day, calls, month, cards, pausedUntil }. */
export async function summaryUsage() {
	const u = (await db.getSetting("summaryUsage")) || {};
	return {
		day: today(),
		calls: u.day === today() ? u.calls || 0 : 0,
		month: month(),
		cards: u.month === month() ? u.cards || 0 : 0,
		pausedUntil: u.pausedUntil || 0,
	};
}

async function saveUsage(u) {
	await db.setSetting("summaryUsage", u);
	window.dispatchEvent(new Event("sy-summary-usage"));
}

/** Whether a card has anything for Gemini to summarize (words, details, or pictures to look at). */
export function canSummarize(a) {
	return !!a && !!(cardText(a) || cardDetails(a) || ((a.type === "image" || a.type === "carousel") && Array.isArray(a.files) && a.files.length));
}

/** A card's text for Gemini: its description and body, pictures and links left out. */
function cardText(a) {
	const body = (a.body || "")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[ \t]+/g, " ")
		.trim();
	const slides = Array.isArray(a.slides) ? a.slides.map((s) => s.caption).filter(Boolean) : [];
	return [a.description, body, ...slides].filter(Boolean).join("\n\n").slice(0, MAX_TEXT);
}

/** The details a card's own fields give (a product's brand and price, a book's authors). */
function cardDetails(a) {
	const out = [];
	const p = a.product;
	if (p) out.push(p.brand && `Brand: ${p.brand}`, Number.isFinite(p.price) && `Price: ${p.price} ${p.currency || ""}`.trim());
	const b = a.book;
	if (b) out.push(Array.isArray(b.authors) && b.authors.length && `Authors: ${b.authors.join(", ")}`, b.published && `Published: ${b.published}`);
	const m = a.movie;
	if (m) {
		out.push(m.year && `Year: ${m.year}`, Array.isArray(m.directors) && m.directors.length && `Directed by: ${m.directors.join(", ")}`);
		out.push(Array.isArray(m.cast) && m.cast.length && `Cast: ${m.cast.slice(0, 6).join(", ")}`, Array.isArray(m.genres) && m.genres.length && `Genres: ${m.genres.join(", ")}`);
	}
	if (a.source) out.push(`From: ${a.source}`);
	return out.filter(Boolean).join("\n");
}

/** A picture made small enough to send (or, `side` smaller, to keep in the history), as a JPEG data: address, or "". */
async function smallPicture(blob, side = PICTURE_SIDE, quality = 0.8) {
	try {
		const bmp = await createImageBitmap(blob);
		const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(bmp.width * scale));
		canvas.height = Math.max(1, Math.round(bmp.height * scale));
		canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
		bmp.close && bmp.close();
		return canvas.toDataURL("image/jpeg", quality);
	} catch (_) {
		return "";
	}
}

/** The pictures a picture or carousel card shows, for Gemini to look at. */
async function cardPictures(a, side) {
	if (a.type !== "image" && a.type !== "carousel") return [];
	const files = (Array.isArray(a.files) ? a.files : []).slice(0, 3);
	return (await Promise.all(files.map((f) => smallPicture(f.file, side, side ? 0.6 : 0.8)))).filter(Boolean);
}

/** Puts a call to Gemini in the "Sent to AI" history: what went, and what came back. */
async function remember(what, input, res, data, small) {
	const result = !res ? "offline" : res.ok ? "ok" : res.status === 429 || res.status === 503 ? "busy" : "failed";
	const { pictures, ...rest } = input;
	await logAiCall({ what, card: input.title || (input.type === "quote" ? "A quote" : input.type === "note" ? "A note" : "A picture"), provider: (data && data.provider) || "", sent: { ...rest, pictures: small }, got: res && res.ok ? answerOf(data) : null, result });
}

let chain = Promise.resolve();

/**
 * The card with Gemini's summary, plot and tags, and its long description
 * dropped; or the card as it was when Gemini can't be asked.
 */
export function summarizeCard(a) {
	return summarizeCardStatus(a).then((r) => r.card);
}

/**
 * The same, with how it went: { card, status: "ok" | "busy" | "offline" |
 * "failed" | "empty" (nothing to summarize) }.
 */
/**
 * A note's own words ({ title, text }), sent by its Send to AI button only:
 * a summary, tags, mood words and feelings. Resolves { card: { summary,
 * tags, vibe, emotions }, status } with status as summarizeCardStatus's.
 */
export function summarizeNoteStatus(n) {
	const run = chain.then(() => summarizeNote(n));
	chain = run.catch(() => {});
	return run.catch(() => ({ card: null, status: "failed" }));
}

async function summarizeNote({ title, text }) {
	const keep = (status) => ({ card: null, status });
	// The person's own writing goes only as their pictures do (COPPA: services/ai-gate.js).
	if (!(await picturesMayGo())) return keep("needs_sign_in");
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return keep("busy");
	const input = { type: "note", title: (title || "").slice(0, 500), text: (text || "").slice(0, 12000) };
	if (!input.text.trim() && !input.title.trim()) return keep("empty");
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (_) {
		await remember("summary", input, null, null, []);
		return keep("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("summary", input, res, data, []);
	if (res.status === 429 || (res.status === 503 && data.error !== "not_configured")) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return keep("busy");
	}
	if (res.status === 503) return keep("nokey");
	await saveUsage({ ...u, calls: u.calls + 1, cards: u.cards + (res.ok ? 1 : 0), pausedUntil: 0 });
	if (!res.ok || typeof data.summary !== "string" || !data.summary) return keep("failed");
	return {
		card: {
			summary: data.summary,
			// Never a private tag from the AI (an older server may still send one): it would hide the card.
			tags: Array.isArray(data.tags) ? withoutPrivateTags(data.tags.filter((t) => typeof t === "string")) : [],
			vibe: Array.isArray(data.vibe) ? data.vibe.filter((w) => typeof w === "string").slice(0, 5) : [],
			emotions: cleanEmotions(data.emotions),
		},
		status: "ok",
	};
}

/**
 * Who said or wrote a quotation (controllers/quote-author.js). Resolves the
 * name, or "" when the AI isn't sure or can't be asked now.
 */
export function quoteAuthor(quote) {
	const run = chain.then(() => askQuoteAuthor(quote));
	chain = run.catch(() => {});
	return run.catch(() => "");
}

async function askQuoteAuthor(quote) {
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return "";
	const input = { type: "quote", text: quote.slice(0, 1500) };
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (_) {
		return "";
	}
	const data = await res.json().catch(() => ({}));
	await remember("author", input, res, data, []);
	if (res.status === 429) await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
	if (!res.ok) return "";
	await saveUsage({ ...u, calls: u.calls + 1, pausedUntil: 0 });
	return typeof data.author === "string" ? data.author.trim() : "";
}

export function summarizeCardStatus(a) {
	const run = chain.then(() => summarize(a));
	chain = run.catch(() => {});
	return run.catch(() => ({ card: a, status: "failed" }));
}

async function summarize(a) {
	const keep = (status) => ({ card: a, status });
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return keep("busy");
	// A series is summarized like a film (a plot, not the ending), a TED talk like any video.
	const type = a.type === "tv" ? "movies" : a.type === "ted" ? "video" : a.type || a.kind;
	// A picture card's own pictures go only once the person may share them (services/ai-gate.js);
	// its words from the open web go either way.
	const mine = (a.type === "image" || a.type === "carousel") && !(await picturesMayGo()) ? [] : null;
	// A song's, album's or playlist's lyrics from LRCLIB (models/lyrics-for-ai.js): the summary and its feelings come from its words.
	const lyrics = typeof a.lyrics === "string" && ["music", "album", "playlist"].includes(type) ? a.lyrics.slice(0, MAX_LYRICS) : "";
	const input = { type, title: a.title || "", text: cardText(a), details: cardDetails(a), ...(lyrics ? { lyrics } : {}), pictures: mine || (await cardPictures(a)) };
	if (!input.text && !input.pictures.length && !input.details && !lyrics) return keep(mine ? "needs_sign_in" : "empty");
	const small = input.pictures.length ? await cardPictures(a, HISTORY_SIDE) : [];
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (_) {
		await remember("summary", input, null, null, small);
		return keep("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("summary", input, res, data, small);
	if (res.status === 429 || res.status === 503) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return keep("busy");
	}
	await saveUsage({ ...u, calls: u.calls + 1, cards: u.cards + (res.ok ? 1 : 0), pausedUntil: 0 });
	if (!res.ok || typeof data.summary !== "string" || !data.summary) return keep("failed");
	const out = { ...a, summary: data.summary, tags: Array.isArray(data.tags) && data.tags.length ? withoutPrivateTags(data.tags) : a.tags };
	// Gemini's plain title in place of the page's (sellers' are stuffed with keywords).
	if (typeof data.title === "string" && data.title.trim()) out.title = data.title.trim();
	if (data.plot) out.plot = data.plot;
	// The line under an article's title that invites the reading (views/cards/article-card.js).
	if (typeof data.hook === "string" && data.hook.trim()) out.hook = data.hook.trim();
	// A book says whether it's fiction: its "plot" is the story, or (non-fiction) its details.
	if (type === "book" && typeof data.fiction === "boolean") out.book = { ...(a.book || {}), fiction: data.fiction };
	// A few mood words, for Same Space to read with the card (models/space.js).
	if (Array.isArray(data.vibe) && data.vibe.length) out.vibe = data.vibe.filter((w) => typeof w === "string").slice(0, 5);
	// The top emotions from the mood meter's list, for the search (models/search.js).
	const emotions = cleanEmotions(data.emotions);
	if (emotions.length) out.emotions = emotions;
	// The facts its own text gives ("Author: …"), kept even when none: the card is then tidied once.
	out.facts = Array.isArray(data.metadata) ? data.metadata : [];
	// The words written in its pictures (handwriting too), for the search.
	if (typeof data.words === "string" && data.words.trim()) out.words = data.words.trim();
	// A book or film keeps its own plot text unless Gemini wrote one.
	if (TRIMMED.includes(type) && (data.plot || !["book", "movies"].includes(type))) {
		out.body = null;
		if (LONG_DESCRIPTION.includes(type)) out.description = "";
	}
	return { card: withCodTag(out, a.title), status: "ok" };
}

/**
 * A title for a picture shared into the app without one (Gemini's app shares
 * only the picture; Pinterest only "Take a look! 📌"): Gemini looks at it and
 * names what it shows. Resolves to the title, or "" when it can't be asked.
 * Counted and rested like a card's summary.
 */
export function titlePicture(blob) {
	return titlePictureStatus(blob).then((r) => r.title);
}

/** The same, with how it went: { title, status: "ok" | "busy" | "offline" | "failed" | "empty" }. */
export function titlePictureStatus(blob) {
	const run = chain.then(() => askTitle(blob));
	chain = run.catch(() => {});
	return run.catch(() => ({ title: "", status: "failed" }));
}

async function askTitle(blob) {
	const { title, status } = await askPicture([blob]);
	return title ? { title, status: "ok" } : { title: "", status: status === "ok" ? "failed" : status };
}

// Pictures go a little bigger to be read than to be named: small handwriting must stay legible.
const READ_SIDE = 1280;

/**
 * Gemini looks at a card's pictures (at most 3): their title, and every
 * word written in them (printed or handwritten). Counted and rested like a
 * summary. Resolves { title, words, status: "ok" | "busy" | "offline" |
 * "failed" | "empty" }.
 */
export function readPictures(blobs) {
	const run = chain.then(() => askPicture(blobs, READ_SIDE));
	chain = run.catch(() => {});
	return run.catch(() => ({ title: "", words: "", status: "failed" }));
}

async function askPicture(blobs, side = PICTURE_SIDE) {
	const none = (status) => ({ title: "", words: "", status });
	// A person's own pictures: signed in and past the age check first (COPPA).
	if (!(await picturesMayGo())) return none("needs_sign_in");
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return none("busy");
	const list = blobs.filter(Boolean).slice(0, 3);
	const pictures = (await Promise.all(list.map((b) => smallPicture(b, side)))).filter(Boolean);
	if (!pictures.length) return none("empty");
	const input = { type: "image", title: "", text: "", details: "", pictures };
	const small = (await Promise.all(list.map((b) => smallPicture(b, HISTORY_SIDE, 0.6)))).filter(Boolean);
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (_) {
		await remember("title", input, null, null, small);
		return none("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("title", input, res, data, small);
	if (res.status === 429 || res.status === 503) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return none("busy");
	}
	await saveUsage({ ...u, calls: u.calls + 1, cards: u.cards + (res.ok ? 1 : 0), pausedUntil: 0 });
	if (!res.ok) return none("failed");
	const title = typeof data.title === "string" ? data.title.trim() : "";
	const words = typeof data.words === "string" ? data.words.trim() : "";
	return title || words ? { title, words, status: "ok" } : none("failed");
}

/** A product whose seller's title offers cash on delivery keeps that as a "cod" tag. */
export function withCodTag(card, sellerTitle) {
	if (card.type !== "product" || !/\b(?:COD|C\.O\.D\.?|cash on delivery)\b/i.test(sellerTitle || "")) return card;
	const tags = card.tags || [];
	return tags.includes("cod") ? card : { ...card, tags: [...tags, "cod"] };
}
