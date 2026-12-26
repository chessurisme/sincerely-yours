import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
// Highlights: the toolbar over selected text (six colours, comment, bookmark,
// define, extract, copy) and over a highlight (recolour or remove).
import { uid } from "../../models/db.js";
import { HIGHLIGHT_COLORS } from "../../models/highlights.js";
import { highlightFromRange } from "../../views/reader/highlights.js";
import { currentReaderNote, readerHighlights, session } from "../../models/reader-session.js";
import { singleWord } from "../../services/dictionary.js";
import { dayKey } from "../../utils/dates.js";
import { fullDate } from "../../utils/format.js";
import { parseQuoteNote, quoteNoteMarkdown } from "../../utils/markdown.js";
import { toast } from "../../views/components/sheet.js";
import { showDefinition } from "../../views/definition-sheet.js";
import { $$ } from "../../views/dom.js";
import { renderReaderBody } from "../../views/reader/content.js";
import { readerBody, readerMeta } from "../../views/reader/elements.js";
import { hideHlBar, hlBar, hlTarget, hlText, readerSelection, showHlBar } from "../../views/reader/highlight-bar.js";
import { markDirty } from "../sync.js";
import { toggleBookmark } from "./bookmarks.js";
import { addComment } from "./comments.js";

let hlColor = HIGHLIGHT_COLORS[0];
let hlPressing = false; // a press on the bar, which may clear the selection on touch screens

async function saveHighlights(list) {
	const base = currentReaderNote();
	if (!base) return;
	let updated = { ...base, updatedAt: new Date().toISOString() };
	if (list.length) updated.highlights = list;
	else delete updated.highlights;
	updated = await saveNoteChange(updated, { base: base });
	session.note = updated;
	renderReaderBody(updated);
	readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	markDirty();
}

/** Highlights the selection in `color`; the new highlight, or null. */
async function highlightSelection(color) {
	const h = hlTarget && hlTarget.range && highlightFromRange(readerBody, hlTarget.range, color);
	if (!h) return null;
	h.id = uid();
	h.createdAt = new Date().toISOString();
	getSelection().removeAllRanges();
	await saveHighlights([...readerHighlights(), h]);
	return h;
}

const asQuote = (text) =>
	text
		.split(/\n+/)
		.map((l) => `> ${l.trim()}`)
		.join("\n>\n");

// Quote marks left at a passage's ends (a quote card draws its own “ ”, so a
// selection of it often starts or ends with one).
const EDGE_QUOTES = /^["“”„‟«»‹›「」『』\s]+|["“”„‟«»‹›「」『』\s]+$/g;

/**
 * A new card of the passage: a quote card naming who said it (or where it
 * came from), or a quote block if it runs over several paragraphs. A passage
 * from a quote card keeps that quote's author, and its quote marks aren't
 * doubled.
 */
async function extractToNote(text) {
	const from = currentReaderNote();
	const source = (from.title || (from.article && from.article.title) || "").trim();
	const fromQuote = parseQuoteNote(from.body);
	// The passage may be a whole quotation already: its marks, maybe its "— who".
	const own = parseQuoteNote(text);
	const oneLine = !/\n/.test(text.trim());
	let body;
	if (own || oneLine) {
		const quote = (own ? own.quote : text).replace(EDGE_QUOTES, "");
		const who = (own && own.author) || (fromQuote && fromQuote.author) || source;
		body = quoteNoteMarkdown(quote, who);
	} else body = `${asQuote(text)}${source ? `\n\n— ${source}` : ""}`;
	const now = new Date();
	const note = { id: uid(), title: "", body, createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now), from: from.id };
	await saveNoteChange(note);
	session.edited = true; // the thread shows the new card once the reader closes
	markDirty({ now: true });
	toast("Saved as a new note");
}

/** The passage a highlight covers, as a range in the card. */
function highlightRange(id) {
	const marks = $$(`mark[data-hl="${CSS.escape(id)}"]`, readerBody);
	if (!marks.length) return null;
	const r = document.createRange();
	r.setStartBefore(marks[0]);
	r.setEndAfter(marks[marks.length - 1]);
	return r;
}

export function initReaderHighlights() {
	document.addEventListener("selectionchange", () => {
		if (hlPressing) return;
		const range = readerSelection();
		if (range) showHlBar({ range: range.cloneRange() });
		else if (hlTarget && hlTarget.range) hideHlBar();
	});
	document.addEventListener("pointerdown", (e) => {
		if (hlBar.hidden || hlBar.contains(e.target) || e.target.closest("mark[data-hl]")) return;
		if (hlTarget && hlTarget.id) hideHlBar();
	});
	// A press on the bar keeps the text selected (and the selection's toolbar up).
	hlBar.addEventListener("mousedown", (e) => e.preventDefault());
	hlBar.addEventListener("pointerdown", () => {
		hlPressing = true;
		setTimeout(() => (hlPressing = false), 600);
	});

	hlBar.addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-hl-action]");
		const target = hlTarget;
		if (!btn || !target) return;
		hlPressing = false;
		const action = btn.dataset.hlAction;
		const text = hlText();
		if (action === "copy") {
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied");
			} catch (e) {
				report("A highlight could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		} else if (action === "extract") {
			if (text) await extractToNote(text);
		} else if (action === "comment") {
			// A comment of its own, kept apart from the note (see addComment).
			const range = target.range || highlightRange(target.id);
			hideHlBar();
			if (range) addComment(range);
			return;
		} else if (action === "bookmark") {
			const range = target.range || highlightRange(target.id);
			if (range) await toggleBookmark(range);
		} else if (action === "define") {
			hideHlBar();
			getSelection().removeAllRanges();
			showDefinition(singleWord(text));
			return;
		} else if (action === "color") {
			hlColor = btn.dataset.color;
			if (target.range) await highlightSelection(hlColor);
			else await saveHighlights(readerHighlights().map((h) => (h.id === target.id ? { ...h, color: hlColor } : h)));
		} else if (action === "remove" && target.id) {
			await saveHighlights(readerHighlights().filter((h) => h.id !== target.id));
		}
		if (target.range) getSelection().removeAllRanges();
		hideHlBar();
	});
}
