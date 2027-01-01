// Same Space: what each card gives the AI, and the rules about when Same
// Space is open. No DOM, so the tests can use it.
//
// Each card is "placed" once: the text model reads `spaceText(n)` and the
// picture model looks at `pictureSources(n)[0]` (or reads `lookText(n)` for
// a card without pictures). A card is placed again only when what it gives
// changes, which `spaceHash` tells: ticking a checkbox, a comment or a new
// date doesn't change it.
import { summaryWords } from "./summary.js";
import { aroundPictures } from "../utils/held-pictures.js";
import { SPACE_MIN_CARDS } from "../config/constants.js";
import { parsePaletteNote } from "../utils/palette.js";
import { toLab } from "./space-score.js";
import { cardEmotions } from "./feelings.js";
import { moodCues } from "./space-mood.js";
import { cardType, DATA_IMAGE_RE } from "./note.js";

// Cards that are a picture: what the "Only images" toggle keeps.
export const PICTURE_TYPES = ["image", "gallery"];

export function isPictureCard(n) {
	return PICTURE_TYPES.includes(cardType(n));
}

export const cardMoodCues = n => moodCues([...(n?.article?.vibe || []), ...cardEmotions(n)]);

/** Whether Same Space is open: there are SPACE_MIN_CARDS cards or more. */
export function spaceReady(count) {
	return count >= SPACE_MIN_CARDS;
}

/** How many more cards until Same Space opens (0 once it's open). */
export function cardsToGo(count) {
	return Math.max(0, SPACE_MIN_CARDS - count);
}

const MAX_TEXT = 2000; // characters; the text model reads about the first 200 words anyway
const MAX_LOOK_WORDS = 30; // the picture model's words are short

/** Markdown as plain words: no pictures, link addresses, marks or checkboxes. */
export function plainWords(md) {
	return aroundPictures(md || "", wordsOf);
}

function wordsOf(md) {
	return md
		.replace(DATA_IMAGE_RE, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^\s*>\s*\[![^\]]*\]/gm, " ")
		.replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/gm, " ")
		.replace(/[☐☑☒✓✔]/g, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/\{:[^}]*\}/g, " ")
		.replace(/https?:\/\/\S+/g, " ")
		.replace(/[#>*_~`|\\]+/g, " ")
		.replace(/^\s*[-=]{3,}\s*$/gm, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** What the text model reads for a card: its name, summary, mood words, emotions, text and tags. */
export function spaceText(n) {
	const a = n.article || {};
	const body = plainWords(n.body);
	const pages = n.pdfText?.pages;
	const excerpts = Array.isArray(pages) ? [...new Set([0, Math.floor(pages.length / 2), pages.length - 1])].map(i => plainWords((pages[i]?.markdown || "").slice(0, 900)).slice(0, 280)).filter(Boolean).join("\n") : "";
	const lines = [
		(n.title || "").trim(),
		a.title && a.title !== n.title ? a.title : "",
		summaryWords(a.summary),
		(n.tags || []).join(", "),
		Array.isArray(a.vibe) ? a.vibe.join(", ") : "",
		cardEmotions(n).length ? `Feels ${cardEmotions(n).join(", ")}` : "",
		a.plot || "",
		typeof n.pictureText === "string" ? n.pictureText.slice(0, 400) : "",
		excerpts,
		plainWords(typeof n.annotation === "string" ? n.annotation : "").slice(0, 400),
		// A long article's point is in its summary: its text comes after.
		body || (typeof a.description === "string" ? a.description : ""),
		(n.attachments || []).map((f) => f.name).join(", "),
	];
	return lines
		.map((l) => String(l).trim())
		.filter(Boolean)
		.join("\n")
		.slice(0, MAX_TEXT);
}

const MAX_FEELING_TEXT = 1500; // characters of a card sent to find its feelings (api/feelings.js)

/** What a card's feelings are found from: its name, its words, its summary and tags. Its own feelings left out. */
export function feelingText(n) {
	const a = n.article || {};
	return [(n.title || "").trim(), a.title && a.title !== n.title ? a.title : "", summaryWords(a.summary), plainWords(n.body) || (typeof a.description === "string" ? a.description : ""), n.pictureText || "", (n.tags || []).join(", ")]
		.map((l) => String(l).trim())
		.filter(Boolean)
		.join("\n")
		.slice(0, MAX_FEELING_TEXT);
}

/** A few words for the picture model to put a card without pictures beside pictures. */
export function lookText(n) {
	const a = n.article || {};
	const text = [n.title || a.title || "", summaryWords(a.summary) || plainWords(n.body)].filter(Boolean).join(". ");
	return text.split(/\s+/).slice(0, MAX_LOOK_WORDS).join(" ");
}

// A pasted picture is kept in the note's text, often hundreds of KB of it.
// Finding it and fingerprinting it read every letter, and doing that for
// every card each time the search box was tapped froze the page for half a
// second. A changed note is a new object, so each note's answer is kept.
const sourcesKnown = new WeakMap();
const hashKnown = new WeakMap();

/** The card's pictures, best first: a file kept in the note ("file:<id>"), a pasted one, or a link. Read only: the list is shared. */
export function pictureSources(n) {
	if (n && typeof n === "object") {
		let known = sourcesKnown.get(n);
		if (!known) sourcesKnown.set(n, (known = Object.freeze(findPictureSources(n))));
		return known;
	}
	return findPictureSources(n);
}

const PICTURE_START = /!\[[^\]]*\]\(\s*<?/g;
const SOURCE_ENDS = [")", " ", "\n", "\t", "\r", ">"];
/**
 * Every `![…](source)` source in a note's text, as `/!\[[^\]]*\]\(\s*<?([^)\s>]+)/`
 * finds them. A pasted picture's source is hundreds of KB: a regex reading it
 * letter by letter took most of a second on a phone at start, for every card;
 * looking for where it ends is many times quicker.
 */
export function pictureLinks(body) {
	const out = [];
	PICTURE_START.lastIndex = 0;
	while (PICTURE_START.exec(body)) {
		const start = PICTURE_START.lastIndex;
		let end = body.length;
		for (const ch of SOURCE_ENDS) {
			// Only up to the end found so far: a mark the note doesn't have at all was
			// looked for through every photo after this one, for each photo.
			const at = body.slice(start, end).indexOf(ch);
			if (at !== -1) end = start + at;
		}
		if (end > start) out.push(body.slice(start, end));
		PICTURE_START.lastIndex = Math.max(end, start + 1);
	}
	return out;
}

function findPictureSources(n) {
	const a = n.article || {};
	const out = [];
	for (const f of n.attachments || []) if (f.kind === "image") out.push(`file:${f.id}`);
	for (const raw of pictureLinks(n.body || "")) {
		const src = raw.includes("\\") ? raw.replace(/\\([!-/:-@[-`{-~])/g, "$1") : raw;
		if (/^(?:https:|data:image\/)/i.test(src)) out.push(src);
	}
	if (a.image) out.push(a.image);
	if (Array.isArray(a.slides)) for (const s of a.slides) if (s && s.src) out.push(s.src);
	// Without a Set: a Set reads every letter of each source to file it, and a
	// pasted picture's is hundreds of KB (over half a second at start, for every card).
	const unique = [];
	for (const s of out) if (typeof s === "string" && /^(?:file:|https:|data:image\/)/.test(s) && !unique.includes(s)) unique.push(s);
	return unique;
}

/** A short fingerprint of a string (FNV-1a), to tell when a card's input changed. */
export function spaceHash(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(36);
}

/** What the picture model would see: the first picture's source, fingerprinted (a pasted picture is long). */
export function pictureHash(n) {
	if (n && typeof n === "object" && hashKnown.has(n)) return hashKnown.get(n);
	const first = pictureSources(n)[0];
	const hash = first ? spaceHash(first) : "";
	if (n && typeof n === "object") hashKnown.set(n, hash);
	return hash;
}

/** A palette card's colors as Lab, for the color thread (null for other cards). */
export function paletteColors(n) {
	if (n.article || (n.attachments && n.attachments.length)) return null;
	const found = parsePaletteNote(n.body);
	if (!found) return null;
	const hex = found.map((c) => cssToHex(c.css)).filter(Boolean);
	return hex.length ? hex.slice(0, 6).map(toLab) : null;
}

function cssToHex(css) {
	const c = (css || "").trim().toLowerCase();
	let m = /^#([0-9a-f]{3})$/.exec(c);
	if (m) return `#${m[1].split("").map((x) => x + x).join("")}`;
	m = /^#([0-9a-f]{6})/.exec(c);
	if (m) return `#${m[1]}`;
	m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c);
	if (m) return `#${[m[1], m[2], m[3]].map((v) => Math.min(255, Number(v)).toString(16).padStart(2, "0")).join("")}`;
	return "";
}

/** Days since 1970 for a card's day ("2026-11-01"). */
export function dayNumber(n) {
	const t = Date.parse(`${n.dayKey || (n.createdAt || "").slice(0, 10)}T00:00:00Z`);
	return Number.isFinite(t) ? Math.round(t / 86400000) : NaN;
}

// ---- The search -------------------------------------------------------------------
//
// Same Space is a search: "space:3f2a9c1d" shows the cards near the card with
// that short ID, "space:3f2a9c1d+images" only the pictures near it, and
// "space:" followed by words ("space: rainy window") the pictures and cards
// that look like those words.

export const SPACE_RE = /(?:^|\s)space:([a-z0-9]{6,16})(\+images)?(?=\s|$)/i;
export const VIBE_RE = /(?:^|\s)space:\s+(.+)$/i;

/** "space:…" read from a search: { id, images } or { words }, or null. */
export function parseSpace(q) {
	const m = SPACE_RE.exec(q || "");
	if (m) return { id: m[1].toLowerCase(), images: !!m[2] };
	const v = VIBE_RE.exec(q || "");
	if (v && v[1].trim()) return { words: v[1].trim() };
	return null;
}

/** The search's words with "space:…" taken out. */
export function withoutSpace(q) {
	return (q || "").replace(SPACE_RE, " ").replace(VIBE_RE, " ").replace(/\s+/g, " ").trim();
}
