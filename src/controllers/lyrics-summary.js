// When LRCLIB's lyrics reach a music card summarized without them, its
// summary is written again from them (services/fill-card.js), so the summary,
// mood words and feelings say how the music feels, not only what it's called.
// The same rules as a new link's summary: only cards saved since this device
// started summarizing (maySummarize), never one locked from the AI, once
// (the card keeps `lyricsRead`), and within the daily count. Loaded when
// lyrics are saved.
import { normalizeArticle } from "../models/note-schema.js";
import { saveNoteChange } from "../models/note-commands.js";
import { summaryMissesLyrics } from "../models/lyrics-for-ai.js";
import { isPrivate } from "../models/private-cards.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { normalizeTags } from "../models/tags.js";
import { fillMissing } from "../services/fill-card.js";
import { maySummarize } from "../services/link-cards/summarize.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

/** Writes a card's summary again from its new lyrics, when it needs and may. */
export async function summarizeFromLyrics(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.aiLocked || isPrivate(n) || state.offline || !summaryMissesLyrics(n) || !(await maySummarize(n))) return;
	const { patch } = await fillMissing(n);
	const cur = state.notes.find((x) => x.id === id);
	if (!cur || !cur.article || !patch.article) return;
	let updated = { ...cur, article: normalizeArticle({ ...cur.article, ...patch.article }, cur.createdAt) || cur.article, updatedAt: new Date().toISOString() };
	if (patch.tags) updated.tags = normalizeTags([...(cur.tags || []), ...patch.tags]);
	updated = await saveNoteChange(updated, { base: cur });
	markDirty();
	renderThread({ keepScroll: true });
	// Open and only being read: the new summary shows at once.
	if (session.note && session.note.id === id) {
		session.note = updated;
		import("../views/reader/content.js").then((m) => m.fillReader(updated));
	}
	window.dispatchEvent(new Event("sy-feelings"));
}
