// "Send to AI" for one card (the button in its metadata): the AI fills in
// whatever the card is still missing, with the tools the app already has.
//   - A link card with no summary: Gemini's summary, plot, tags and feelings
//     (services/link-cards/summarize.js), as a new link gets.
//   - A note the person wrote, with no summary yet: a summary, tags and
//     feelings from its words (summarizeNoteStatus). Only from this button.
//   - A picture with no title: a title for what it shows.
//   - Any card with pictures (kept, pasted in its text, or a picture card):
//     every word written in them, handwriting too (pictureText), so the
//     search finds the card by them.
//   - Any card with no feelings yet (or new words since): its feelings
//     (services/feelings.js).
// Never a card locked from the AI. Every call shows in "Sent to AI". This
// only asks; controllers/reader/extras.js puts what came back on the card.
import * as attFiles from "./attachments.js";
import { soloFile } from "../models/note.js";
import { feelingText, pictureSources } from "../models/space.js";
import { lyricsForAi, summaryMissesLyrics } from "../models/lyrics-for-ai.js";
import { cardsToFeel, sendCard as sendFeelings } from "./feelings.js";
import { canSummarize, readPictures, summarizeCardStatus, summarizeNoteStatus } from "./link-cards/summarize.js";

// A note shorter than this has nothing to sum up (its feelings are still asked for).
const NOTE_MIN = 40;

const tell = () => window.dispatchEvent(new Event("sy-feelings"));

// The cards being filled in now, by ID.
const filling = new Set();

/** The file ID of the picture a card is, when it's a picture card. */
function pictureOf(n) {
	const f = soloFile(n);
	if (f && f.kind === "image") return f.id;
	const a = n.article;
	return a && a.type === "image" && a.media && a.media.fileId ? a.media.fileId : null;
}

/**
 * The pictures of a card the AI can read the words in: its own files, ones
 * pasted into its text, and pictures linked in its text. Not a link card's
 * cover (a page's own picture), which its summary already looks at.
 */
function readableSources(n) {
	const cover = n.article && n.article.type !== "image" ? n.article.image : "";
	return pictureSources(n).filter((src) => src !== cover);
}

/**
 * Which pictures a card's words were read from, as a short key: a card
 * whose pictures change is read again. (A pasted picture is megabytes of
 * text: its length and ends are enough to tell it apart.)
 */
export function picturesKey(n) {
	const srcs = readableSources(n);
	if (!srcs.length) return "";
	const parts = srcs.map((src) => (src.startsWith("data:") ? `d${src.length}:${src.slice(22, 54)}:${src.slice(-32)}` : src));
	let h = 0;
	for (const ch of parts.join("|")) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
	return `${srcs.length}-${(h >>> 0).toString(36)}`;
}

/** A picture's file, from a card's source ("file:<id>", a data: or https: address), or null. */
async function blobOf(src) {
	if (src.startsWith("file:")) return attFiles.blobFor(src.slice(5)).catch(() => null);
	try {
		const res = await fetch(src);
		return res.ok ? await res.blob() : null;
	} catch (_) {
		return null; // a site that doesn't share its pictures
	}
}

/** The pictures kept with a picture or carousel card, as the summary wants them ({ id, file }). */
async function keptPictures(n) {
	const a = n.article;
	if (!a || (a.type !== "image" && a.type !== "carousel")) return [];
	const ids = (n.attachments || []).filter((f) => f.kind === "image").map((f) => f.id).slice(0, 3);
	const files = await Promise.all(ids.map(async (id) => ({ id, file: await attFiles.blobFor(id).catch(() => null) })));
	return files.filter((f) => f.file);
}

/** What a link card sends for its summary: what it was fetched with, and the text kept in the note. */
export async function summaryInput(n) {
	return { ...n.article, body: n.body || "", files: await keptPictures(n), lyrics: lyricsForAi(n) };
}

/** What the AI could still fill in on a card: some of "summary", "tidy" (its tags, title and facts), "title", "words", "feelings". */
export function missingParts(n) {
	if (!n || n.aiLocked) return [];
	const out = [];
	const a = n.article;
	// The picture count is left out here (it needs the files); a picture card is summarized when it's sent.
	if (a && !a.summary && (canSummarize({ ...a, body: n.body }) || a.type === "image" || a.type === "carousel")) out.push("summary");
	// A song summarized before its lyrics came: written again, from them.
	else if (!(a && a.summaryByHand) && summaryMissesLyrics(n)) out.push("summary");
	// A card with a summary the AI never tidied (no facts list yet): its title, tags and facts are looked at once.
	else if (a && a.summary && a.facts === undefined && canSummarize({ ...a, body: n.body })) out.push("tidy");
	// A note the person wrote: its summary and tags, once (a summary written by hand stays).
	if (!a && !n.summary && !n.canvas && feelingText(n).length >= NOTE_MIN) out.push("note");
	if (!a && !(n.title || "").trim() && pictureOf(n)) out.push("title");
	const key = picturesKey(n);
	if (key && n.pictureTextFor !== key) out.push("words");
	if (cardsToFeel([n]).length) out.push("feelings");
	return out;
}

/**
 * What a card's "Send to AI" button can do: "send" (something is missing),
 * "sending", "sent" (nothing left to fill in), "empty" (nothing the AI could
 * read) or "locked" (never sent).
 */
export function cardAiState(n) {
	if (n.aiLocked) return "locked";
	if (filling.has(n.id)) return "sending";
	if (missingParts(n).length) return "send";
	return feelingText(n) || n.article || picturesKey(n) ? "sent" : "empty";
}

// Worst first: what the button says when parts didn't come.
const RANK = ["needs_sign_in", "off", "nokey", "offline", "busy", "failed"];
const worse = (a, b) => (RANK.indexOf(a) !== -1 && (RANK.indexOf(b) === -1 || RANK.indexOf(a) < RANK.indexOf(b)) ? a : b);

/**
 * Asks the AI for everything a card is missing. Resolves
 * { filled: ["summary", "tags", "title", "words", "feelings"…], patch, status }:
 * `patch` is what to put on the card ({ article: {…}, tags, title,
 * pictureText, pictureTextFor, summary and emotions for a note }), to be
 * saved by the caller; `status` is "ok", or why some part didn't come
 * ("busy", "off", "nokey", "offline", "failed"); "sent" when nothing was missing.
 */
export async function fillMissing(n) {
	const parts = missingParts(n);
	if (!parts.length) return { filled: [], patch: {}, status: "sent" };
	if (filling.has(n.id)) return { filled: [], patch: {}, status: "busy" };
	filling.add(n.id);
	tell();
	const filled = [];
	const patch = {};
	let status = "ok";
	const miss = (why) => (status = status === "ok" ? why : worse(why, status));
	try {
		if (parts.includes("summary") || parts.includes("tidy")) {
			const input = await summaryInput(n);
			const { card, status: got } = await summarizeCardStatus(input);
			if (got === "ok") {
				const { summary, plot, hook, book, vibe, emotions, facts } = card;
				patch.article = { summary, ...(plot ? { plot } : {}), ...(hook ? { hook } : {}), ...(book ? { book } : {}), ...(vibe ? { vibe } : {}), ...(emotions ? { emotions } : {}), ...(Array.isArray(facts) ? { facts } : {}), ...(input.lyrics ? { lyricsRead: true } : {}) };
				// The cleaned title (the AI's, in English or the card's own language), when it changed.
				if (card.title && card.title !== n.article.title) {
					patch.article.title = card.title;
					filled.push("title");
				}
				// A summary the person wrote stays theirs; the rest the AI found still comes in.
				if (n.article.summaryByHand) delete patch.article.summary;
				else if (parts.includes("summary")) filled.push("summary");
				if (Array.isArray(card.tags) && card.tags.length) {
					patch.tags = card.tags;
					filled.push("tags");
				}
				if (emotions && emotions.length) filled.push("feelings");
				// A picture card's summary read the words in its pictures too.
				if (parts.includes("words") && (n.article.type === "image" || n.article.type === "carousel") && typeof card.words === "string") {
					patch.pictureText = card.words;
					patch.pictureTextFor = picturesKey(n);
					if (card.words) filled.push("words");
				}
			} else if (got !== "empty") miss(got);
			// Nothing to read in a tidy-only card: its facts list is kept empty, so it isn't asked again.
			else if (!parts.includes("summary")) patch.article = { facts: [] };
		}
		if (parts.includes("note")) {
			const { card, status: got } = await summarizeNoteStatus({ title: n.title, text: feelingText(n) });
			if (got === "ok") {
				patch.summary = card.summary;
				filled.push("summary");
				if (card.tags.length) {
					patch.tags = card.tags;
					filled.push("tags");
				}
				// Kept by the caller once the card is saved: they are for its words with the new tags.
				if (card.emotions.length && cardsToFeel([n]).length) {
					patch.emotions = card.emotions;
					filled.push("feelings");
				}
			} else if (got !== "empty") miss(got);
		}
		// One look at the pictures gives both a title and the words in them.
		const needTitle = parts.includes("title");
		const needWords = parts.includes("words") && patch.pictureTextFor === undefined;
		if (needTitle || needWords) {
			const blobs = [];
			for (const src of readableSources(n)) {
				if (blobs.length >= 3) break;
				const blob = await blobOf(src);
				if (blob) blobs.push(blob);
			}
			const { title, words, status: got } = blobs.length ? await readPictures(blobs) : { title: "", words: "", status: "empty" };
			if (got === "ok") {
				if (needTitle && title) {
					patch.title = title;
					filled.push("title");
				}
				if (needWords) {
					// Kept even when there were no words, so the pictures aren't sent again.
					patch.pictureText = words;
					patch.pictureTextFor = picturesKey(n);
					if (words) filled.push("words");
				}
			} else if (got !== "empty") miss(got);
		}
		// Feelings the summary brought are enough; otherwise the feelings AI is
		// asked, with what was just filled in (a picture's new title is words too).
		const after = { ...n, ...(patch.title ? { title: patch.title } : {}), ...(patch.pictureText ? { pictureText: patch.pictureText } : {}), article: n.article ? { ...n.article, ...(patch.article || {}) } : n.article };
		if (!filled.includes("feelings") && cardsToFeel([after]).length) {
			const got = await sendFeelings(after);
			if (got === "ok") filled.push("feelings");
			else if (got !== "sent") miss(got);
		}
		return { filled, patch, status };
	} finally {
		filling.delete(n.id);
		tell();
	}
}
