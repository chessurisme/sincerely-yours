// A quotation saved without a name ("…" with no "— who" under it): the AI is
// asked who said it, and a name it is sure of is added under the quote, as
// if typed (utils/markdown.js: quoteNoteMarkdown). The person can change or
// take it out like any other words. Loaded only when such a quote is saved.
//
// It goes only as the person's own cards do: signed in and past the age
// check (services/ai-gate.js), online, and never for a private card or one locked from the AI.
import { report } from "../models/problems.js";
import { saveNoteChange } from "../models/note-commands.js";
import { isPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { picturesMayGo } from "../services/ai-gate.js";
import { quoteAuthor } from "../services/link-cards/summarize.js";
import { parseQuoteNote, quoteNoteMarkdown } from "../utils/markdown.js";
import { toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

/** A quote note with no author, or null. */
function bareQuote(n) {
	if (!n || n.article || n.aiLocked || isPrivate(n)) return null;
	const q = parseQuoteNote(n.body);
	return q && !q.author ? q : null;
}

export async function findQuoteAuthor(id) {
	const n = state.notes.find((x) => x.id === id);
	const q = bareQuote(n);
	if (!q || !navigator.onLine || !(await picturesMayGo())) return;
	const author = await quoteAuthor(q.quote);
	if (!author) return;
	// Only onto the quote as it was asked about: a name typed meanwhile, or new words, win.
	const cur = state.notes.find((x) => x.id === id);
	const now = bareQuote(cur);
	if (!now || now.quote !== q.quote) return;
	try {
		await saveNoteChange({ ...cur, body: quoteNoteMarkdown(q.quote, author), updatedAt: new Date().toISOString() }, { base: cur });
	} catch (e) {
		report("A quote's author could not be saved", e, { level: "warn", part: "Saving" });
		return;
	}
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	toast(`Added who said it: ${author}`);
}
