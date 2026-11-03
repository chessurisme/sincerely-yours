// "Send to AI" for one card (the button in its metadata): the AI fills in
// whatever the card is still missing, with the tools the app already has.
//   - A link card with no summary: Gemini's summary, plot, tags and feelings
//     (services/link-cards/summarize.js), as a new link gets.
//   - A picture with no title: a title for what it shows.
//   - Any card with no feelings yet (or new words since): its feelings
//     (services/feelings.js).
// Never a card locked from the AI. Every call shows in "Sent to AI". This
// only asks; controllers/reader/extras.js puts what came back on the card.
import * as att from "../models/attachments.js";
import { soloFile } from "../models/note.js";
import { feelingText } from "../models/space.js";
import { cardsToFeel, sendCard as sendFeelings } from "./feelings.js";
import { canSummarize, summarizeCardStatus, titlePictureStatus } from "./link-cards/summarize.js";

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

/** The pictures kept with a picture or carousel card, as the summary wants them ({ id, file }). */
async function keptPictures(n) {
	const a = n.article;
	if (!a || (a.type !== "image" && a.type !== "carousel")) return [];
	const ids = (n.attachments || []).filter((f) => f.kind === "image").map((f) => f.id).slice(0, 3);
	const files = await Promise.all(ids.map(async (id) => ({ id, file: await att.blobFor(id).catch(() => null) })));
	return files.filter((f) => f.file);
}

/** What a link card sends for its summary: what it was fetched with, and the text kept in the note. */
async function summaryInput(n) {
	return { ...n.article, body: n.body || "", files: await keptPictures(n) };
}

/** What the AI could still fill in on a card: some of "summary", "title", "feelings". */
export function missingParts(n) {
	if (!n || n.aiLocked) return [];
	const out = [];
	const a = n.article;
	// The picture count is left out here (it needs the files); a picture card is summarized when it's sent.
	if (a && !a.summary && (canSummarize({ ...a, body: n.body }) || a.type === "image" || a.type === "carousel")) out.push("summary");
	if (!a && !(n.title || "").trim() && pictureOf(n)) out.push("title");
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
	return feelingText(n) || n.article || pictureOf(n) ? "sent" : "empty";
}

// Worst first: what the button says when parts didn't come.
const RANK = ["off", "nokey", "offline", "busy", "failed"];
const worse = (a, b) => (RANK.indexOf(a) !== -1 && (RANK.indexOf(b) === -1 || RANK.indexOf(a) < RANK.indexOf(b)) ? a : b);

/**
 * Asks the AI for everything a card is missing. Resolves
 * { filled: ["summary", "tags", "title", "feelings"…], patch, status }:
 * `patch` is what to put on the card ({ article: {…}, tags, title }), to be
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
		if (parts.includes("summary")) {
			const { card, status: got } = await summarizeCardStatus(await summaryInput(n));
			if (got === "ok") {
				const { summary, plot, vibe, emotions } = card;
				patch.article = { summary, ...(plot ? { plot } : {}), ...(vibe ? { vibe } : {}), ...(emotions ? { emotions } : {}) };
				filled.push("summary");
				if (Array.isArray(card.tags) && card.tags.length) {
					patch.tags = card.tags;
					filled.push("tags");
				}
				if (emotions && emotions.length) filled.push("feelings");
			} else if (got !== "empty") miss(got);
		}
		if (parts.includes("title")) {
			const blob = await att.blobFor(pictureOf(n)).catch(() => null);
			const { title, status: got } = blob ? await titlePictureStatus(blob) : { title: "", status: "empty" };
			if (got === "ok") {
				patch.title = title;
				filled.push("title");
			} else if (got !== "empty") miss(got);
		}
		// Feelings the summary brought are enough; otherwise the feelings AI is
		// asked, with what was just filled in (a picture's new title is words too).
		const after = { ...n, ...(patch.title ? { title: patch.title } : {}), article: n.article ? { ...n.article, ...(patch.article || {}) } : n.article };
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
