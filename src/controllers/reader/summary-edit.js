// The AI's summary of a card is the person's to change. The pencil beside
// "Summary" turns it into a box to write in; saved, it is marked
// `summaryByHand`, so the AI never writes over it unasked (services/fill-card.js).
// Clearing it gives the card back to the AI.
import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { normalizeArticle } from "../../models/note-schema.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { fillSummary } from "../../views/reader/tags.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

const text = () => $("#reader-summary-text");
const form = () => $("#reader-summary-form");
const input = () => $("#reader-summary-input");

/** Where a card keeps its summary: a link card's article, or the note itself. */
const holder = (n) => n.article || n;

function openEdit() {
	const n = session.note;
	if (!n) return;
	input().value = holder(n).summary || "";
	text().hidden = true;
	form().hidden = false;
	$("#reader-summary-edit").hidden = true;
	input().focus();
}

function closeEdit() {
	form().hidden = true;
	text().hidden = false;
	$("#reader-summary-edit").hidden = false;
	$("#reader-summary-edit").focus({ preventScroll: true });
}

async function saveEdit() {
	const open = session.note;
	const cur = open && state.notes.find((x) => x.id === open.id);
	if (!cur) return closeEdit();
	const words = input().value.replace(/\s+\n/g, "\n").trim();
	if (words === (holder(cur).summary || "")) return closeEdit();
	const kept = { ...holder(cur) };
	if (words) {
		kept.summary = words;
		kept.summaryByHand = true;
	} else {
		delete kept.summary;
		delete kept.summaryByHand;
	}
	const next = cur.article ? { ...cur, article: normalizeArticle(kept, cur.createdAt) || cur.article } : kept;
	next.updatedAt = new Date().toISOString();
	try {
		const saved = await saveNoteChange(next, { base: cur });
		if (session.note && session.note.id === saved.id) session.note = saved;
		fillSummary(saved);
		renderThread({ keepScroll: true });
		markDirty({ now: true });
		toast(words ? "Summary saved" : "Summary cleared");
	} catch (e) {
		report("Your summary could not be saved", e, { part: "Saving" });
		toast("Could not save the summary. Please try again.");
	}
}

export function initReaderSummaryEdit() {
	$("#reader-summary-edit").addEventListener("click", openEdit);
	$("#reader-summary-cancel").addEventListener("click", closeEdit);
	form().addEventListener("submit", (e) => {
		e.preventDefault();
		void saveEdit();
	});
	input().addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			// Only the edit closes, not the card.
			e.stopPropagation();
			closeEdit();
		} else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			void saveEdit();
		}
	});
}
