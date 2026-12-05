// "Send to AI" without the reader: asks the AI for what a card is missing
// (services/fill-card.js) and puts it on the card. The reader's AI button
// (controllers/reader/extras.js) and a new link card (link-cards.js,
// share-target.js) both use it, so a card is never asked twice for one part.
import { forgetFeelings } from "../models/feelings.js";
import { saveNoteChange } from "../models/note-commands.js";
import { normalizeArticle } from "../models/note-schema.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { normalizeTags } from "../models/tags.js";
import { fillMissing, missingParts } from "../services/fill-card.js";
import { keepFeelings } from "../services/feelings.js";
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
	}
	return copy;
}

/**
 * Asks the AI for what card `id` is missing and saves it. Resolves
 * { filled, status, updated } (`updated` only when the card changed).
 * `again` asks as if the card was never sent (Regenerate).
 */
export async function fillCard(id, { again = false } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.aiLocked) return { filled: [], status: "locked", updated: null };
	// Regenerate: the AI is asked as if the card had none of what it gave before.
	if (again) forgetFeelings(id);
	const { filled, patch, status } = await fillMissing(again ? asIfNeverSent(n) : n);
	const cur = state.notes.find((x) => x.id === id);
	let updated = null;
	if (cur && !cur.aiLocked && (patch.article || patch.summary || patch.tags || patch.title || patch.pictureTextFor !== undefined)) {
		updated = { ...cur, updatedAt: new Date().toISOString() };
		if (patch.article && cur.article) {
			const merged = { ...cur.article, ...patch.article };
			// Asked to regenerate, the new summary takes the place of one written by hand.
			if (again && patch.article.summary) delete merged.summaryByHand;
			updated.article = normalizeArticle(merged, cur.createdAt) || cur.article;
		}
		// A note's own summary; one the person wrote stays unless they asked again.
		if (patch.summary && !cur.article && (again || !cur.summaryByHand)) {
			updated.summary = patch.summary;
			delete updated.summaryByHand;
		}
		if (patch.tags) updated.tags = normalizeTags([...(cur.tags || []), ...patch.tags]);
		// A title typed meanwhile wins.
		if (patch.title && !(cur.title || "").trim()) updated.title = patch.title;
		// The words read in its pictures (kept beside its text, for the search).
		if (patch.pictureTextFor !== undefined) {
			updated.pictureTextFor = patch.pictureTextFor;
			if (patch.pictureText) updated.pictureText = patch.pictureText;
			else delete updated.pictureText;
		}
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

// Cards already sent on their own this session: never twice.
const autoSent = new Set();

/**
 * A new link card (an article, a product, a shared post…) is sent to the AI
 * on its own, as if Send to AI was pressed, so its OCR, feelings and the rest
 * come in with its summary and the button shows bot-check. Quietly: no toasts,
 * and a card that needs a sign-in just waits for the button. Notes the person
 * writes (no `article`) are never sent this way.
 */
export async function autoFill(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || !n.article || n.aiLocked || autoSent.has(id) || state.offline) return;
	if (!missingParts(n).length) return;
	autoSent.add(id);
	const { updated } = await fillCard(id).catch(() => ({ updated: null }));
	// Open and only being read: what came shows at once.
	if (updated && session.note && session.note.id === id && session.preview < 0) {
		session.note = updated;
		import("../views/reader/content.js").then((m) => m.fillReader(updated)).catch(() => {});
	}
}
