// The AI's summary of a card is the person's to change. The pencil beside
// "Summary" turns it into a box to write in; saved, it is marked
// `summaryByHand`, so the AI never writes over it unasked (services/fill-card.js).
// Clearing it gives the card back to the AI. Lists are typed as light Markdown
// (models/summary.js), with three buttons for those who don't know the marks. A box
// in a summary is ticked right there. "Generate Summary Again" is in the card's "…" (./more-menu.js).
import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { mediaFile } from "../../models/hearing.js";
import { normalizeArticle } from "../../models/note-schema.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { listLines, nextItem } from "../../models/summary.js";
import { dropEmptyItems, setCheckboxInMarkdown } from "../../utils/markdown.js";
import { haptic } from "../../utils/haptics.js";
import { playFrom } from "../../views/attachments.js";
import { toast } from "../../views/components/sheet.js";
import { showSent } from "../../views/reader/ai-quick.js";
import { $ } from "../../views/dom.js";
import { readerAtts } from "../../views/reader/elements.js";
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

const openCard = () => session.note && state.notes.find((x) => x.id === session.note.id);

/** Card `cur` saved with this summary, now the person's own ("" takes it off). Resolves the saved card. */
async function saveSummary(cur, words) {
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
	const saved = await saveNoteChange(next, { base: cur });
	if (session.note && session.note.id === saved.id) session.note = saved;
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	return saved;
}

async function saveEdit() {
	const cur = openCard();
	if (!cur) return closeEdit();
	// A blank line stays: it parts the sentence from its list.
	const words = dropEmptyItems(input().value.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n")).trim();
	if (words === (holder(cur).summary || "")) return closeEdit();
	try {
		const saved = await saveSummary(cur, words);
		if (session.note?.id === saved.id) fillSummary(saved);
		toast(words ? "Summary saved" : "Summary cleared");
	} catch (e) {
		report("Your summary could not be saved", e, { part: "Saving" });
		toast("Could not save the summary. Please try again.");
	}
}

// Ticks are saved one after the other, so two quick ones both stay.
let ticking = Promise.resolve();

async function tick(box, checked, id) {
	// Saved even when the card was closed meanwhile.
	const cur = state.notes.find((x) => x.id === id);
	if (!cur) return;
	try {
		// The ticks are the person's, so the AI must not write over them unasked.
		await saveSummary(cur, setCheckboxInMarkdown(holder(cur).summary || "", Number(box.dataset.summaryBox), checked));
		box.defaultChecked = checked;
	} catch (e) {
		report("A checkbox in a summary could not be saved", e, { part: "Saving" });
		box.checked = !checked;
		toast("The checkbox change was not saved. Please try again.");
	}
}

/** Puts `text` in place of the box's letters from `start` to `end`, in a way Ctrl+Z takes back. */
function replaceRange(start, end, text) {
	input().setSelectionRange(start, end);
	if (!document.execCommand(text ? "insertText" : "delete", false, text)) input().setRangeText(text, start, end, "end");
}

/** The picked lines (or the one being typed) become a list, or stop being one. */
function toggleList(kind) {
	const box = input();
	box.focus();
	const all = box.value;
	const start = all.lastIndexOf("\n", box.selectionStart - 1) + 1;
	const next = all.indexOf("\n", box.selectionEnd);
	const end = next < 0 ? all.length : next;
	replaceRange(start, end, listLines(all.slice(start, end), kind));
}

function onEnter(e) {
	const box = input();
	if (e.isComposing || e.shiftKey || box.selectionStart !== box.selectionEnd) return;
	const at = box.selectionStart;
	const start = box.value.lastIndexOf("\n", at - 1) + 1;
	const next = nextItem(box.value.slice(start, at));
	if (!next) return;
	e.preventDefault();
	if (next.clear) replaceRange(start, at, "");
	else replaceRange(at, at, next.insert);
}

/** Asks the AI for a new summary; one in the person's own words is only replaced after the sheet says so. */
export function writeAgain() {
	const cur = openCard();
	if (!cur || cur.aiLocked) return;
	if (holder(cur).summaryByHand) return showSent(cur);
	toast("Writing a new summary…");
	window.dispatchEvent(new CustomEvent("sy-ai-send", { detail: { id: cur.id, again: true } }));
}

export function initReaderSummaryEdit() {
	text().addEventListener("click", (e) => {
		const time = e.target.closest("[data-summary-time]");
		const file = time && mediaFile(session.note);
		if (file) playFrom(readerAtts, file.id, Number(time.dataset.summaryTime));
	});
	text().addEventListener("change", (e) => {
		const box = e.target.closest?.("[data-summary-box]");
		const id = session.note?.id;
		if (!box || !id) return;
		haptic("tap");
		const { checked } = box;
		ticking = ticking.then(() => tick(box, checked, id));
	});
	form().addEventListener("click", (e) => {
		const btn = e.target.closest("[data-summary-list]");
		if (btn) toggleList(btn.dataset.summaryList);
	});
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
		} else if (e.key === "Enter") onEnter(e);
	});
}
