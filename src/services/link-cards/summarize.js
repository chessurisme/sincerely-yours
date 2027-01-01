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
import { noted, report } from "../../models/problems.js";
import { cleanEmotions } from "../../config/emotions.js";
import { captionKey } from "../../models/captions.js";
import { answerOf, logAiCall } from "../../models/ai-history.js";
import { db } from "../../models/db.js";
import { picturesMayGo } from "../ai-gate.js";
import { MAX_SPOKEN } from "../../models/hearing.js";
import { MAX_LYRICS } from "../../models/lyrics-for-ai.js";
import { withoutPrivateTags } from "../../models/private-cards.js";

export const DAILY = 100;

// Cards whose description gives way to the summary.
const TRIMMED = ["product", "book", "movies", "image", "carousel"];
// ...and of those, the ones whose `description` is long text, not a short line of details.
export const LONG_DESCRIPTION = ["product", "image", "carousel"];
// Cards whose own pictures are looked at with their words.
const SHOWN = ["image", "carousel", "post"];
const MAX_TEXT = 12000;
// Big enough that small print and handwriting stay legible.
const PICTURE_SIDE = 1280;
export const MAX_PICTURES = 6; // in one call, as api/summarize.js takes them
const MAX_PICTURE = 600000; // characters of one picture's data: address, so six fit in one request
const TALL = 2.2; // a picture this many times taller than wide (a long screenshot) goes in pieces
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
	return !!a && !!(cardText(a) || cardDetails(a) || (SHOWN.includes(a.type) && Array.isArray(a.files) && a.files.length));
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

/** A picture ready to draw: a bitmap, or an <img> for what only that opens (an SVG). */
async function openPicture(blob) {
	try {
		return await createImageBitmap(blob);
	} catch (_) {
		const url = URL.createObjectURL(blob);
		try {
			const img = new Image();
			img.src = url;
			await img.decode();
			return img;
		} finally {
			URL.revokeObjectURL(url);
		}
	}
}

/** One piece of a picture (`top` to `top + height`), made small, as a JPEG data: address. */
function drawSmall(pic, width, top, height, side, quality) {
	const scale = Math.min(1, side / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const ctx = canvas.getContext("2d");
	// A JPEG has no see-through parts: without white under them they turn black, and dark words on them vanish.
	ctx.fillStyle = "#fff";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(pic, 0, top, width, height, 0, 0, canvas.width, canvas.height);
	let out = canvas.toDataURL("image/jpeg", quality);
	for (let q = quality - 0.2; out.length > MAX_PICTURE && q > 0.2; q -= 0.2) out = canvas.toDataURL("image/jpeg", q);
	return out.length > MAX_PICTURE ? "" : out;
}

/**
 * A picture made small enough to send, as JPEG data: addresses: one, or for a
 * long screenshot up to three pieces from top to bottom, since shrunk whole
 * its words couldn't be read. [] when it can't be opened.
 */
async function sendable(blob, side = PICTURE_SIDE) {
	try {
		const pic = await openPicture(blob);
		const width = pic.width || 1024;
		const height = pic.height || 1024;
		const pieces = height / width > TALL ? Math.min(3, Math.ceil(height / width / TALL)) : 1;
		const each = Math.ceil(height / pieces);
		const out = Array.from({ length: pieces }, (_, i) => drawSmall(pic, width, i * each, Math.min(each, height - i * each), side, 0.8));
		pic.close && pic.close();
		return out.filter(Boolean);
	} catch (_) {
		return [];
	}
}

/** The small copy of a sent picture for the history, or "". */
async function historyPicture(blob) {
	try {
		const pic = await openPicture(blob);
		const out = drawSmall(pic, pic.width || 1024, 0, pic.height || 1024, HISTORY_SIDE, 0.6);
		pic.close && pic.close();
		return out;
	} catch (_) {
		return "";
	}
}

/**
 * Several pictures ready to send, each in its pieces, MAX_PICTURES in all: every
 * picture's first piece before any second. { pictures, pieces: how many each took (0: it wouldn't open) }.
 */
async function allSendable(blobs) {
	const each = await Promise.all(blobs.slice(0, MAX_PICTURES).map((b) => sendable(b)));
	let room = MAX_PICTURES - each.filter((p) => p.length).length;
	const sent = each.map((p) => {
		const more = Math.min(room, Math.max(0, p.length - 1));
		room -= more;
		return p.slice(0, 1 + more);
	});
	return { pictures: sent.flat(), pieces: sent.map((p) => p.length) };
}

/** The pictures (files) made small enough to send, for a chat with Orbit (services/orbit.js). */
export const smallPictures = async (blobs) => (await allSendable(blobs)).pictures;

/** The answer's captions, one for each of the pictures asked about ("" where there is none). */
function captionsFor(pieces, data) {
	const list = Array.isArray(data.captions) ? data.captions : [];
	let next = 0;
	const each = pieces.map((count) => (count ? list[next++] : ""));
	return next === list.length ? each.map((c) => (typeof c === "string" ? c.trim() : "")) : pieces.map(() => "");
}

/** The pictures ({ id, file }) a picture, carousel or post card shows, for Gemini to look at. */
function cardPictures(a) {
	if (!SHOWN.includes(a.type)) return [];
	return (Array.isArray(a.files) ? a.files : []).filter(({ file: f }) => f && !/^(?:video|audio|application\/pdf)/.test(f.type || "")).slice(0, MAX_PICTURES);
}

/** Puts a call to Gemini in the "Sent to AI" history: what went, and what came back. */
async function remember(what, input, res, data, small) {
	const result = !res ? "offline" : res.ok ? "ok" : res.status === 429 || res.status === 503 ? "busy" : "failed";
	const { pictures, ...rest } = input;
	await logAiCall({ what, card: input.title || (input.type === "quote" ? "A quote" : input.type === "note" ? "A note" : input.type === "canvas" ? "A canvas" : input.type === "media" ? `A ${input.kind === "video" ? "video" : "recording"}` : "A picture"), provider: (data && data.provider) || "", sent: { ...rest, pictures: small }, got: res && res.ok ? answerOf(data) : null, result, status: res?.status, reason: data?.error });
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
 * A note's or canvas's own words, and the pictures on a canvas ({ type: "note" |
 * "canvas", title, text, blobs }), sent by its Send to AI button only: a
 * summary, tags, mood words and feelings. Resolves { card: { summary,
 * tags, vibe, emotions }, status } with status as summarizeCardStatus's.
 */
export function summarizeNoteStatus(n) {
	const run = chain.then(() => summarizeNote(n));
	chain = run.catch(() => {});
	return run.catch(noted("The AI could not sum up a note", { part: "AI" }, { card: null, status: "failed" }));
}

async function summarizeNote({ type = "note", kind = type, title, text, blobs = [] }) {
	const keep = (status) => ({ card: null, status });
	// The person's own writing goes only as their pictures do (COPPA: services/ai-gate.js).
	if (!(await picturesMayGo())) return keep("needs_sign_in");
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return keep("busy");
	const { pictures } = await allSendable(blobs);
	const input = { type, kind, title: (title || "").slice(0, 500), text: (text || "").slice(0, type === "media" ? MAX_TEXT + MAX_SPOKEN : MAX_TEXT), ...(pictures.length ? { pictures } : {}) };
	if (!input.text.trim() && !input.title.trim() && !pictures.length) return keep("empty");
	const small = pictures.length ? (await Promise.all(blobs.map(historyPicture))).filter(Boolean) : [];
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (e) {
		report("The AI could not be reached to sum up a note", e, { level: "warn", part: "AI" });
		await remember("summary", input, null, null, small);
		return keep("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("summary", input, res, data, small);
	if (res.status === 429 || (res.status === 503 && data.error !== "not_configured")) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return keep("busy");
	}
	if (res.status === 503) return keep("nokey");
	await saveUsage({ ...u, calls: u.calls + 1, cards: u.cards + (res.ok ? 1 : 0), pausedUntil: 0 });
	if (!res.ok || typeof data.summary !== "string" || !data.summary) return keep("failed");
	return {
		card: {
			title: typeof data.title === "string" ? data.title.trim() : "",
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
	return run.catch(noted("The AI could not find a quote's author", { part: "AI" }, ""));
}

async function askQuoteAuthor(quote) {
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return "";
	const input = { type: "quote", text: quote.slice(0, 1500) };
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (e) {
		report("The AI could not be reached to find a quote's author", e, { level: "warn", part: "AI" });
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
	return run.catch(noted("The AI could not sum up a card", { part: "AI" }, { card: a, status: "failed" }));
}

async function summarize(a) {
	const keep = (status) => ({ card: a, status });
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return keep("busy");
	// A series is summarized like a film (a plot, not the ending), a TED talk like any video.
	const type = a.type === "tv" ? "movies" : a.type === "ted" ? "video" : a.type || a.kind;
	// A picture card's own pictures go only once the person may share them (services/ai-gate.js);
	// its words from the open web go either way.
	const kept = cardPictures(a);
	const files = kept.map((f) => f.file);
	const locked = files.length > 0 && !(await picturesMayGo());
	// A song's, album's or playlist's lyrics from LRCLIB (models/lyrics-for-ai.js): the summary and its feelings come from its words.
	const lyrics = typeof a.lyrics === "string" && ["music", "album", "playlist"].includes(type) ? a.lyrics.slice(0, MAX_LYRICS) : "";
	const { pictures, pieces } = locked ? { pictures: [], pieces: [] } : await allSendable(files);
	const input = { type, kind: a.type || a.kind, title: a.title || "", text: cardText(a), details: cardDetails(a), ...(lyrics ? { lyrics } : {}), pictures, ...(pictures.length ? { pieces: pieces.filter(Boolean) } : {}) };
	// A card that is its pictures is never summed up from its site's name alone.
	if (!input.text && !input.pictures.length && !lyrics && (!input.details || files.length)) return keep(locked ? "needs_sign_in" : "empty");
	const small = input.pictures.length ? (await Promise.all(files.map(historyPicture))).filter(Boolean) : [];
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (e) {
		report("The AI could not be reached to sum up a card", e, { level: "warn", part: "AI" });
		await remember("summary", input, null, null, small);
		return keep("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("summary", input, res, data, small);
	if (res.status === 503 && data.error === "not_configured") return keep("nokey");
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
	// Kept even when there were none, so the pictures aren't sent again for them.
	if (input.pictures.length && typeof data.words === "string") out.words = data.words.trim();
	// A sentence for each of its pictures (models/captions.js), by the file it is kept as.
	if (pictures.length) out.captions = Object.fromEntries(captionsFor(pieces, data).map((text, i) => [kept[i].id ? captionKey(`file:${kept[i].id}`) : "", text]).filter(([key, text]) => key && text));
	// A book or film keeps its own plot text unless Gemini wrote one.
	if (TRIMMED.includes(type) && (data.plot || !["book", "movies"].includes(type))) {
		out.body = null;
		if (LONG_DESCRIPTION.includes(type)) out.description = "";
	}
	return { card: withCodTag(out, a.title), status: "ok" };
}

/**
 * Gemini looks at a card's pictures (at most MAX_PICTURES): their title, a
 * summary, tags and feelings, and every word written in them (printed or
 * handwritten). Counted and rested like a summary. Resolves
 * { title, words, summary, tags, emotions, captions (one for each picture, "" for none), status: "ok" | "busy" | "offline" |
 * "failed" | "empty" }.
 */
export function readPictures(blobs) {
	const run = chain.then(() => askPicture(blobs));
	chain = run.catch(() => {});
	return run.catch((e) => { report("The AI could not read a picture", e, { level: "warn", part: "AI" }); return nothingRead("failed"); });
}

const nothingRead = (status) => ({ title: "", words: "", summary: "", tags: [], emotions: [], captions: [], status });

async function askPicture(blobs) {
	const none = nothingRead;
	// A person's own pictures: signed in and past the age check first (COPPA).
	if (!(await picturesMayGo())) return none("needs_sign_in");
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return none("busy");
	const list = blobs.filter(Boolean).slice(0, MAX_PICTURES);
	const { pictures, pieces } = await allSendable(list);
	if (!pictures.length) return none("empty");
	const input = { type: "image", title: "", text: "", details: "", pictures, pieces: pieces.filter(Boolean) };
	const small = (await Promise.all(list.map(historyPicture))).filter(Boolean);
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (e) {
		report("The AI could not be reached to read a picture", e, { level: "warn", part: "AI" });
		await remember("title", input, null, null, small);
		return none("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("title", input, res, data, small);
	if (res.status === 503 && data.error === "not_configured") return none("nokey");
	if (res.status === 429 || res.status === 503) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return none("busy");
	}
	await saveUsage({ ...u, calls: u.calls + 1, cards: u.cards + (res.ok ? 1 : 0), pausedUntil: 0 });
	if (!res.ok) return none("failed");
	const title = typeof data.title === "string" ? data.title.trim() : "";
	const words = typeof data.words === "string" ? data.words.trim() : "";
	if (!title && !words) return none("failed");
	return {
		title,
		words,
		summary: typeof data.summary === "string" ? data.summary.trim() : "",
		tags: Array.isArray(data.tags) ? withoutPrivateTags(data.tags.filter((t) => typeof t === "string")) : [],
		emotions: cleanEmotions(data.emotions),
		captions: captionsFor(pieces, data),
		status: "ok",
	};
}

/**
 * A caption for one picture, when it is opened with none
 * (controllers/reader/caption.js). Counted and rested like a summary.
 * Resolves { text, status }, with status as readPictures's.
 */
export function captionPicture(blob) {
	const run = chain.then(() => askCaption(blob));
	chain = run.catch(() => {});
	return run.catch(noted("The AI could not write a caption", { part: "AI" }, { text: "", status: "failed" }));
}

async function askCaption(blob) {
	const none = (status) => ({ text: "", status });
	// A person's own picture: signed in and past the age check first (COPPA).
	if (!(await picturesMayGo())) return none("needs_sign_in");
	const u = await summaryUsage();
	if (u.pausedUntil > Date.now() || u.calls >= DAILY) return none("busy");
	const { pictures, pieces } = await allSendable([blob]);
	if (!pictures.length) return none("empty");
	const input = { type: "caption", pictures, pieces };
	const small = [await historyPicture(blob)].filter(Boolean);
	let res;
	try {
		res = await fetch("/api/summarize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	} catch (e) {
		report("The AI could not be reached to write a caption", e, { level: "warn", part: "AI" });
		await remember("caption", input, null, null, small);
		return none("offline");
	}
	const data = await res.json().catch(() => ({}));
	await remember("caption", input, res, data, small);
	if (res.status === 429 || (res.status === 503 && data.error !== "not_configured")) {
		await saveUsage({ ...u, pausedUntil: Date.now() + (data.retryAfter || 60) * 1000 });
		return none("busy");
	}
	if (res.status === 503) return none("nokey");
	await saveUsage({ ...u, calls: u.calls + 1, pausedUntil: 0 });
	const [text = ""] = res.ok ? captionsFor(pieces, data) : [];
	return { text, status: res.ok ? (text ? "ok" : "empty") : "failed" };
}

/** A product whose seller's title offers cash on delivery keeps that as a "cod" tag. */
export function withCodTag(card, sellerTitle) {
	if (card.type !== "product" || !/\b(?:COD|C\.O\.D\.?|cash on delivery)\b/i.test(sellerTitle || "")) return card;
	const tags = card.tags || [];
	return tags.includes("cod") ? card : { ...card, tags: [...tags, "cod"] };
}
