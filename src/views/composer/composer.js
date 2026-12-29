// The editor's Save button and its hint when folded away.
import { composer } from "../../models/composer-session.js";
import { state } from "../../models/state.js";
import { isEmptyMarkdown, trimMarkdown } from "../../utils/markdown.js";
import { renderQuickNote } from "../door.js";
import { editorBody, editorHint, editorSave } from "./elements.js";

const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

let refreshTimer = 0;

export function refreshSave() {
	clearTimeout(refreshTimer);
	refreshTimer = 0;
	// The word count in the corner, like the reader's; nothing while it's empty.
	const words = (editorBody.getText().match(WORD_RE) || []).length;
	const count = document.getElementById("editor-words");
	// A checklist also counts its boxes beside the words: "2 of 5 done · 14 words".
	const tasks = editorBody.getTasks?.() || { done: 0, total: 0 };
	const parts = [];
	if (tasks.total) parts.push(`${tasks.done.toLocaleString()} of ${tasks.total.toLocaleString()} done`);
	if (words) parts.push(`${words.toLocaleString()} word${words === 1 ? "" : "s"}`);
	if (count) count.textContent = parts.join(" · ");
	// A picture is enough to save: a note of photos isn't written out just to see that it isn't empty.
	editorSave.disabled = !composer.files.length && !editorBody.hasPicture() && isEmptyMarkdown(trimMarkdown(editorBody.getMarkdown()));
}

/**
 * refreshSave while typing: it reads the whole note, so it waits for a short
 * pause rather than running on every key. While the note is still empty it
 * runs at once, so Save lights up with the first word.
 */
export function scheduleRefreshSave() {
	if (editorSave.disabled) {
		refreshSave();
		return;
	}
	clearTimeout(refreshTimer);
	refreshTimer = setTimeout(refreshSave, 150);
}

// What the folded editor says when a draft is waiting, one picked at random each time.
const DRAFT_LINES = [
	"Your draft is still waiting for you...",
	"A half-written letter is waiting...",
	"Pick up where you left off...",
	"Your words are waiting to be finished...",
	"Something unsent is waiting, sincerely...",
	"Your unfinished thought is still here...",
	"A draft is keeping your place...",
];

/**
 * The folded editor's line: "Start typing here...", or, with a draft waiting,
 * a line saying so in plain text. The side panel also offers to continue it.
 */
export function refreshCollapsedHint() {
	const waiting = !!(!isEmptyMarkdown(state.draft.body) || state.draft.title.trim() || state.draft.files.length);
	editorHint.classList.toggle("editor__hint-text--draft", waiting);
	document.getElementById("editor")?.classList.toggle("editor--draft", waiting);
	const tab = document.getElementById("tab-notepad");
	tab.classList.toggle("side__item--draft", waiting);
	tab.lastElementChild.textContent = waiting ? "Continue" : "New Card";
	tab.title = waiting ? "Continue your draft" : "New Card";
	editorHint.textContent = waiting ? DRAFT_LINES[Math.floor(Math.random() * DRAFT_LINES.length)] : "Start typing here...";
	renderQuickNote();
}
