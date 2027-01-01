// What Orbit reads of a card picked for a chat (no DOM, tested): its words, as
// written, and which of its pictures. Only a card the person picked ever goes,
// and never one that is private or blocked from the AI.
import { withoutDataImages } from "../utils/data-images.js";
import { noteType, TYPE_LABEL } from "./card-types.js";
import { plainLyrics } from "./lyrics-for-ai.js";
import { linkedNote, shortId } from "./note-links.js";
import { conversationMessages, isConversation } from "./note.js";
import { shortName } from "./on-this-day.js";
import { MAX_CARDS } from "./orbit-chats.js";
import { notePdfMarkdown } from "./pdf-text.js";
import { isPrivate } from "./private-cards.js";
import { pictureSources } from "./space.js";
import { canvasPictures, canvasWords } from "./words-for-ai.js";

const MAX_WORDS = 12000; // of one card, the same as api/_chat.js takes
export const MAX_PICTURES = 6; // at once, for all the cards together

/** Whether a card may be picked at all. */
export const mayAsk = (n) => !!n && !n.aiLocked && !isPrivate(n);

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").join(", ") : typeof v === "string" || Number.isFinite(v) ? String(v) : "");
const line = (label, v) => (list(v) ? `${label}: ${list(v)}` : "");

/** The facts a link card holds in its own fields. */
function factsOf(a) {
	return [
		line("Link", a.link || a.url),
		line("From", a.source || a.site),
		line("By", a.byline || a.author || a.book?.authors || a.movie?.directors),
		line("Published", a.publishedAt || a.book?.published || a.movie?.year),
		line("Brand", a.product?.brand),
		a.product && Number.isFinite(a.product.price) ? `Price: ${a.product.price} ${a.product.currency || ""}`.trim() : "",
		line("Cast", a.movie?.cast),
		list(a.facts) && (Array.isArray(a.facts) ? a.facts.filter((x) => typeof x === "string").join("\n") : list(a.facts)),
		line("Summary", a.summary),
		line("Plot", a.plot),
		a.description && a.description !== a.summary ? line("Description", a.description) : "",
	];
}

/** A text with each `![alt](source)` in it as a note of which picture stands there. `sent`: Map(source → its numbers among the pictures sent). */
const markPictures = (text, sent) =>
	text.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)[^)]*\)/g, (_, alt, src) => {
		const number = sent.get(src.replace(/\\([!-/:-@[-`{-~])/g, "$1"));
		return `[${number ? `Picture ${number}` : "A picture you were not given"}${alt.trim() ? `: ${alt.trim()}` : ""}]`;
	});

/** { title, kind, text } for one card. Checklists keep their ticks and tables their columns, so "what is left?" has an answer. `sent`: as for markPictures. */
export function cardForOrbit(n, sent = new Map()) {
	const a = n.article;
	const text = [
		line("Saved", typeof n.createdAt === "string" ? n.createdAt.slice(0, 10) : ""),
		...(a ? factsOf(a) : [line("Summary", n.summary)]),
		n.canvas ? canvasWords(n.canvas) : markPictures(withoutDataImages(n.body || ""), sent),
		a && isConversation(n) ? conversationMessages(n).map((m) => `${m.author || m.role || ""}: ${m.text}`).join("\n") : "",
		n.lyrics ? `Lyrics:\n${plainLyrics(n.lyrics)}` : "",
		notePdfMarkdown(n),
		n.pictureText ? `Words in its pictures: ${n.pictureText}` : "",
		line("Tags", n.tags),
	];
	return { title: (n.title || a?.title || shortName(n) || "").slice(0, 300), kind: TYPE_LABEL[noteType(n)] || "Note", text: text.map((t) => String(t || "").trim()).filter(Boolean).join("\n").slice(0, MAX_WORDS) };
}

/** Which pictures to send, best first: each card's first, then each one's second. [{ src, card: its place in `notes` }], twice as many as go, since a site may not give one. */
export function picturesForOrbit(notes) {
	const most = MAX_PICTURES * 2;
	const each = notes.map((n) => (n.canvas ? canvasPictures(n.canvas) : pictureSources(n)));
	const out = [];
	for (let i = 0; out.length < most && each.some((e) => i < e.length); i++) each.forEach((e, card) => e[i] && out.length < most && !out.some((p) => p.src === e[i]) && out.push({ src: e[i], card }));
	return out;
}

/** The cards named by their ID in what was typed ("46e3bfa2", "#46e3bfa2", "[[46e3bfa2]]"). */
export function cardsTyped(text) {
	const found = [];
	for (const [, id] of text.matchAll(/(?<![a-z0-9-])#?([a-z0-9]{8})(?![a-z0-9-])/gi)) {
		const n = linkedNote(id);
		// The ID itself, not a card whose title happens to be an eight-letter word.
		if (n && shortId(n) === id.toLowerCase() && mayAsk(n) && !found.includes(n.id)) found.push(n.id);
	}
	return found.slice(0, MAX_CARDS);
}
