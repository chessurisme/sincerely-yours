// "Send to AI" for one card: the AI fills in what the card is still missing. Never a
// card locked from the AI. This only asks; the caller puts what came back on the
// card. What each kind of card gets: docs/wiki/ai.md.
import * as attFiles from "./attachments.js";
import { captionKey } from "../models/captions.js";
import { noteType } from "../models/card-types.js";
import { isPictureCard } from "../models/ai-auto.js";
import { heardWords, mediaFile, timedWords } from "../models/hearing.js";
import { isPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { feelingText, pictureSources } from "../models/space.js";
import { canvasPictures, wordsForAi } from "../models/words-for-ai.js";
import { lyricsForAi, summaryMissesLyrics } from "../models/lyrics-for-ai.js";
import { cardsToFeel, sendCard as sendFeelings } from "./feelings.js";
import { picturesMayGo } from "./ai-gate.js";
import { canSummarize, MAX_PICTURES, readPictures, summarizeCardStatus, summarizeNoteStatus } from "./link-cards/summarize.js";

// A note shorter than this has nothing to sum up (its feelings are still asked for).
const NOTE_MIN = 40;

const tell = () => window.dispatchEvent(new Event("sy-feelings"));

// The cards being filled in now, by ID.
const filling = new Set();

// How far Whisper is with a card's recording, by ID: { stage: "download" | "hear", percent }.
const hearing = new Map();
export const hearingOf = (id) => hearing.get(id) || null;

/** Whether a card's recording still has to be heard by Whisper before it can be sent. */
export const needsHearing = (n) => missingParts(n).includes("media") && !heardWords(n);

// Link cards whose summary looks at their kept pictures (and reads the words in them).
const SHOWN = ["image", "carousel", "post"];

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
export async function blobOf(src) {
	if (src.startsWith("file:")) return attFiles.blobFor(src.slice(5)).catch(() => null);
	try {
		const res = await fetch(src);
		return res.ok ? await res.blob() : null;
	} catch (_) {
		return null; // a site that doesn't share its pictures
	}
}

/** The pictures kept with a picture, carousel or post card, as the summary wants them ({ id, file }). */
async function keptPictures(n) {
	const a = n.article;
	if (!a || !SHOWN.includes(a.type)) return [];
	const ids = (n.attachments || []).filter((f) => f.kind === "image").map((f) => f.id).slice(0, MAX_PICTURES);
	const files = await Promise.all(ids.map(async (id) => ({ id, file: await attFiles.blobFor(id).catch(() => null) })));
	return files.filter((f) => f.file);
}

/** The pictures on a canvas's board, as files, for its summary to look at. */
async function boardPictures(n) {
	const blobs = await Promise.all(canvasPictures(n.canvas).slice(0, MAX_PICTURES).map(blobOf));
	return blobs.filter(Boolean);
}

/** What a link card sends for its summary: what it was fetched with, and the text kept in the note. */
export async function summaryInput(n) {
	return { ...n.article, body: n.body || "", files: await keptPictures(n), lyrics: lyricsForAi(n) };
}

/** What the AI could still fill in on a card: some of "summary", "tidy" (its tags, title and facts), "look" (a picture card's summary, tags and feelings), "note", "media" (a summary of its recording or video), "title", "words", "feelings". */
export function missingParts(n) {
	if (!n || n.aiLocked) return [];
	const out = [];
	const a = n.article;
	// The picture count is left out here (it needs the files); a picture card is summarized when it's sent.
	if (a && !a.summary && (canSummarize({ ...a, body: n.body }) || SHOWN.includes(a.type))) out.push("summary");
	// A song summarized before its lyrics came: written again, from them.
	else if (!(a && a.summaryByHand) && summaryMissesLyrics(n)) out.push("summary");
	// A card with a summary the AI never tidied (no facts list yet): its title, tags and facts are looked at once.
	else if (a && a.summary && a.facts === undefined && canSummarize({ ...a, body: n.body })) out.push("tidy");
	// A card that is only its pictures: what they show.
	const pictures = isPictureCard(n);
	if (pictures && !n.summary) out.push("look");
	// A note, canvas or PDF of the person's: its summary and tags, once (a summary written by hand stays).
	// With a recording or video on it, that is listened to and looked at with its words.
	if (!pictures && !n.summary && mediaFile(n)) out.push("media");
	else if (!a && !pictures && !n.summary && ((n.title || "").trim().length + wordsForAi(n).length >= NOTE_MIN || canvasPictures(n.canvas).length)) out.push("note");
	if (pictures && !(n.title || "").trim()) out.push("title");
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
	return feelingText(n) || n.summary || n.article || picturesKey(n) ? "sent" : "empty";
}

// Worst first: what the button says when parts didn't come.
const RANK = ["needs_sign_in", "stopped", "too_long", "silent", "off", "nokey", "offline", "busy", "failed"];
const worse = (a, b) => (RANK.indexOf(a) !== -1 && (RANK.indexOf(b) === -1 || RANK.indexOf(a) < RANK.indexOf(b)) ? a : b);

/**
 * A card's recording or video, for its summary: its words from Whisper and a video's
 * pictures are made on this device, and only those go, never the file. Resolves
 * { card, status, transcript }: the words are handed back even when the AI
 * couldn't be asked, so they aren't listened for again.
 */
async function sumUpMedia(n) {
	// Before the wait, not after it: nothing is listened to that couldn't be sent.
	if (!(await picturesMayGo())) return { status: "needs_sign_in" };
	const meta = mediaFile(n);
	const blob = await attFiles.blobFor(meta.id).catch(() => null);
	if (!blob) return { status: "failed" };
	const { hearFile } = await import("./hear/index.js");
	let cues = heardWords(n);
	let transcript;
	if (!cues) {
		const heard = await hearFile(blob, meta, (stage, share) => {
			const percent = Math.floor(share * 100);
			const was = hearing.get(n.id);
			if (was && was.stage === stage && was.percent === percent) return;
			hearing.set(n.id, { stage, percent });
			tell();
		});
		if (heard.status !== "ok" && !(heard.status === "silent" && meta.kind === "video")) return { status: heard.status };
		cues = heard.cues;
		if (cues.length) transcript = { cues, from: "device", file: meta.id, lang: heard.lang, auto: true, at: new Date().toISOString() };
	}
	const blobs = meta.kind === "video" ? await (await import("./hear/frames.js")).frameSheets(blob) : [];
	if (!cues.length && !blobs.length) return { status: "silent", transcript };
	// Listening takes minutes: the card may have been locked, made private or deleted meanwhile.
	const cur = state.notes.find((x) => x.id === n.id);
	if (!cur || cur.aiLocked || isPrivate(cur)) return { status: "stopped", transcript };
	hearing.delete(n.id);
	tell();
	const own = wordsForAi(n);
	const text = [own && `The person's own words on the card:\n${own}`, cues.length && `What is said, with times:\n${timedWords(cues)}`].filter(Boolean).join("\n\n");
	return { ...(await summarizeNoteStatus({ type: "media", kind: meta.kind, title: n.title, text, blobs })), transcript };
}

/**
 * Asks the AI for everything a card is missing. Resolves
 * { filled: ["summary", "tags", "title", "words", "feelings"…], patch, status }:
 * `patch` is what to put on the card ({ article: {…}, tags, title,
 * pictureText, pictureTextFor, captions, summary and emotions for a note }), to be
 * saved by the caller; `status` is "ok", or why some part didn't come
 * ("busy", "off", "nokey", "offline", "failed", and for a recording "silent", "too_long", "stopped"); "sent" when nothing was missing.
 * `only` picks from the missing parts (what may go unasked, models/ai-auto.js).
 */
export async function fillMissing(n, { only = (_, parts) => parts } = {}) {
	const parts = only(n, missingParts(n));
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
				if (card.captions && Object.keys(card.captions).length) patch.captions = card.captions;
				// A picture card's summary read the words in its pictures too.
				if (parts.includes("words") && SHOWN.includes(n.article.type) && input.files.length && typeof card.words === "string") {
					patch.pictureText = card.words;
					patch.pictureTextFor = picturesKey(n);
					if (card.words) filled.push("words");
				}
			} else if (got !== "empty") miss(got);
			// Nothing to read in a tidy-only card: its facts list is kept empty, so it isn't asked again.
			else if (!parts.includes("summary")) patch.article = { facts: [] };
		}
		if (parts.includes("note")) {
			const { card, status: got } = await summarizeNoteStatus({ type: n.canvas ? "canvas" : "note", kind: noteType(n), title: n.title, text: wordsForAi(n), blobs: await boardPictures(n) });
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
		if (parts.includes("media")) {
			const { card, status: got, transcript } = await sumUpMedia(n);
			if (transcript) patch.transcript = transcript;
			if (got === "ok") {
				patch.summary = card.summary;
				filled.push("summary");
				if (card.title && !(n.title || "").trim()) {
					patch.title = card.title;
					filled.push("title");
				}
				if (card.tags.length) {
					patch.tags = card.tags;
					filled.push("tags");
				}
				if (card.emotions.length && !Array.isArray(n.feelings)) {
					patch.emotions = card.emotions;
					filled.push("feelings");
				}
			} else miss(got);
			// Blocked from the AI while it was listened to: nothing else of it goes either.
			if (got === "stopped") return { filled, patch, status };
		}
		// One look at the pictures gives a title, a summary, tags, feelings and the words in them.
		const needLook = parts.includes("look");
		const needTitle = parts.includes("title");
		const needWords = parts.includes("words") && patch.pictureTextFor === undefined;
		if (needLook || needTitle || needWords) {
			const blobs = [];
			const looked = [];
			for (const src of readableSources(n)) {
				if (blobs.length >= MAX_PICTURES) break;
				const blob = await blobOf(src);
				if (blob) blobs.push(blob) && looked.push(src);
			}
			const { title, words, summary, tags, emotions, captions, status: got } = blobs.length ? await readPictures(blobs) : { status: "empty" };
			if (got === "ok") {
				// A sentence for each picture, shown under it in the viewer.
				const found = looked.map((src, i) => [captionKey(src), captions[i]]).filter(([, text]) => text);
				if (found.length) patch.captions = { ...patch.captions, ...Object.fromEntries(found) };
				if (needTitle && title) {
					patch.title = title;
					filled.push("title");
				}
				if (needLook) {
					if (summary) {
						patch.summary = summary;
						filled.push("summary");
					}
					if (tags.length) {
						patch.tags = tags;
						filled.push("tags");
					}
					if (emotions.length && !Array.isArray(n.feelings)) {
						patch.emotions = emotions;
						filled.push("feelings");
					}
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
		if (parts.includes("feelings") && !filled.includes("feelings") && cardsToFeel([after]).length) {
			// A card's own writing goes only once the person may share it (services/ai-gate.js).
			const got = n.article || (await picturesMayGo()) ? await sendFeelings(after) : "needs_sign_in";
			if (got === "ok") filled.push("feelings");
			else if (got !== "sent") miss(got);
		}
		return { filled, patch, status };
	} finally {
		filling.delete(n.id);
		hearing.delete(n.id);
		tell();
	}
}
