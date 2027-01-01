// "Send to AI" without the reader: asks the AI for what a card is missing
// (services/fill-card.js) and puts it on the card. The reader's AI button
// (controllers/reader/extras.js) and a new link card (link-cards.js,
// share-target.js) both use it, so a card is never asked twice for one part.
import { noted } from "../models/problems.js";
import { autoParts, mayTryAgain } from "../models/ai-auto.js";
import { withAiCaptions } from "../models/captions.js";
import { forgetFeelings } from "../models/feelings.js";
import { saveNoteChange } from "../models/note-commands.js";
import { normalizeArticle } from "../models/note-schema.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { titleAfterAi } from "../models/stock-titles.js";
import { normalizeTags } from "../models/tags.js";
import { fillMissing, missingParts } from "../services/fill-card.js";
import { keepFeelings } from "../services/feelings.js";
import { LONG_DESCRIPTION, maySummarize } from "../services/link-cards/summarize.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

/** A copy of a card without what the AI gave it, so all of it is asked for again. */
export function asIfNeverSent(n) {
	const copy = { ...n };
	delete copy.pictureTextFor;
	delete copy.summary;
	delete copy.summaryByHand;
	if (n.article) {
		const { summary: _s, summaryByHand: _h, facts: _f, emotions: _e, lyricsRead: _l, ...rest } = n.article;
		copy.article = rest;
		// Its long description gave way to the summary (link-cards/summarize.js): the
		// summary is then all there is to read, so the AI gets that rather than nothing.
		if (LONG_DESCRIPTION.includes(rest.type) && !rest.description && n.article.summary) rest.description = n.article.summary;
	}
	return copy;
}

/**
 * Asks the AI for what card `id` is missing and saves it. Resolves
 * { filled, status, updated } (`updated` only when the card changed).
 * `again` asks as if the card was never sent (Regenerate); `only` picks from
 * the missing parts.
 */
export async function fillCard(id, { again = false, only } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.aiLocked) return { filled: [], status: "locked", updated: null };
	// Regenerate: the AI is asked as if the card had none of what it gave before.
	if (again) forgetFeelings(id);
	const { filled, patch: got, status } = await fillMissing(again ? asIfNeverSent(n) : n, { only });
	const cur = state.notes.find((x) => x.id === id);
	// Locked from the AI meanwhile: only what Whisper heard stays, since that was made on this device.
	const patch = !cur?.aiLocked ? got : got.transcript ? { transcript: got.transcript } : {};
	let updated = null;
	if (cur && (patch.transcript || patch.article || patch.summary || patch.tags || patch.title || patch.captions || patch.pictureTextFor !== undefined)) {
		updated = { ...cur, updatedAt: new Date().toISOString() };
		if (patch.article && cur.article) {
			const merged = { ...cur.article, ...patch.article };
			// Asked to regenerate, the new summary takes the place of one written by hand.
			if (again && patch.article.summary) delete merged.summaryByHand;
			updated.article = normalizeArticle(merged, cur.createdAt) || cur.article;
			updated.title = titleAfterAi(cur, patch.article.title);
		}
		// A note's own summary; one the person wrote stays unless they asked again.
		if (patch.summary && !cur.article && (again || !cur.summaryByHand)) {
			updated.summary = patch.summary;
			delete updated.summaryByHand;
		}
		if (patch.transcript) updated.transcript = patch.transcript;
		if (patch.tags) updated.tags = normalizeTags([...(cur.tags || []), ...patch.tags]);
		// A title typed meanwhile wins.
		if (patch.title && !(cur.title || "").trim()) updated.title = patch.title;
		// The words read in its pictures (kept beside its text, for the search).
		if (patch.pictureTextFor !== undefined) {
			updated.pictureTextFor = patch.pictureTextFor;
			if (patch.pictureText) updated.pictureText = patch.pictureText;
			else delete updated.pictureText;
		}
		if (patch.captions) updated = withAiCaptions(updated, patch.captions);
		// Saved even when the card was closed while the AI worked.
		updated = await saveNoteChange(updated, { base: cur });
		// A note's feelings from its summary, for its words as now saved (services/feelings.js).
		if (patch.emotions) await keepFeelings(updated, patch.emotions);
		markDirty({ now: true });
		renderThread({ keepScroll: true });
	}
	window.dispatchEvent(new Event("sy-feelings"));
	return { filled, status, updated };
}

// How often each new card was sent on its own (localStorage, on this device), so
// one the AI can't read isn't asked about for ever.
const TRIES_KEY = "sy-ai-tries";

function triesKept() {
	try {
		const kept = JSON.parse(localStorage.getItem(TRIES_KEY) || "{}");
		return kept && typeof kept === "object" ? kept : {};
	} catch (_) {
		return {};
	}
}

function countTry(id) {
	const kept = Object.entries(triesKept()).filter(([k]) => k !== id);
	try {
		// The newest 200 are enough: only a week's cards are tried again.
		localStorage.setItem(TRIES_KEY, JSON.stringify(Object.fromEntries([...kept, [id, (triesKept()[id] || 0) + 1]].slice(-200))));
	} catch (_) {
		/* fine: it is then tried again next time */
	}
}

// The AI couldn't be reached or asked: the card waits and isn't counted as tried.
const WAITS = ["busy", "offline", "nokey", "needs_sign_in"];

/**
 * A new card with something to look at (a link, a post, a picture however it
 * came in: dropped, uploaded, pasted, shared, from the extension or the API)
 * is sent to the AI on its own, as if Send to AI was pressed. Quietly: no
 * toasts. Of a written note only its pictures go; its words wait for the button
 * (models/ai-auto.js). One that didn't get through is sent again by catchUp.
 * Resolves the status.
 */
export async function autoFill(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || state.offline || !autoParts(n, missingParts(n)).length) return "sent";
	const { updated, status } = await fillCard(id, { only: autoParts }).catch(noted("The AI could not fill in a card", { part: "AI" }, { updated: null, status: "failed" }));
	if (!WAITS.includes(status)) countTry(id);
	if (status !== "ok" && status !== "sent") catchUpSoon();
	// Open and only being read: what came shows at once.
	if (updated && session.note && session.note.id === id && session.preview < 0) {
		session.note = updated;
		import("../views/reader/content.js").then((m) => m.fillReader(updated)).catch(noted("The open card could not show what the AI added", { part: "Reader" }));
	}
	return status;
}

// What makes a card worth sending again. Feelings alone don't: the server may have them switched off.
const WORTH = ["summary", "look", "title", "words"];

const ROUND = 10; // cards in one go: the server takes 12 calls a minute
let catching = false;

/**
 * Sends the past week's cards the AI hasn't seen yet: it was busy, the app
 * was offline, signed out or closed, or the card came in from the API. A few
 * at a time, stopping as soon as the AI can't be asked. Run when the app opens,
 * comes back online, and a while after a card didn't get through.
 */
export async function catchUp() {
	if (catching || state.offline) return;
	catching = true;
	try {
		const tries = triesKept();
		const waiting = [];
		for (const n of state.notes) {
			if (waiting.length >= ROUND) break;
			if (!mayTryAgain(n, tries[n.id]) || !autoParts(n, missingParts(n)).some((p) => WORTH.includes(p))) continue;
			if (await maySummarize(n)) waiting.push(n.id);
		}
		let last = "";
		for (const id of waiting) {
			last = await autoFill(id);
			if (WAITS.includes(last)) break;
			// One got through: the waits start over, and a full round means there may be more.
			if (last === "ok") again = 0;
		}
		if (waiting.length === ROUND && !WAITS.includes(last)) catchUpSoon();
	} finally {
		catching = false;
	}
}

// A little later each time, and no more once these are used up (until the app opens again).
const AGAIN_AFTER = [2 * 60000, 10 * 60000, 60 * 60000];
let again = 0;
let timer = 0;

function catchUpSoon() {
	if (timer || again >= AGAIN_AFTER.length) return;
	timer = setTimeout(() => {
		timer = 0;
		catchUp();
	}, AGAIN_AFTER[again++]);
}
