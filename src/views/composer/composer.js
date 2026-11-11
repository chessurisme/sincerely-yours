// The editor's Save button and its hint when folded away.
import { composer } from "../../models/composer-session.js";
import { state } from "../../models/state.js";
import { isEmptyMarkdown, trimMarkdown } from "../../utils/markdown.js";
import { editorBody, editorHint, editorSave, editorShuffle, editorTitle } from "./elements.js";

const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

let refreshTimer = 0;

export function refreshSave() {
	clearTimeout(refreshTimer);
	refreshTimer = 0;
	const bodyText = trimMarkdown(editorBody.getMarkdown());
	// The word count in the corner, like the reader's; nothing while it's empty.
	const words = (editorBody.getText().match(WORD_RE) || []).length;
	const count = document.getElementById("editor-words");
	if (count) count.textContent = words ? `${words.toLocaleString()} word${words === 1 ? "" : "s"}` : "";
	editorSave.disabled = isEmptyMarkdown(bodyText) && !composer.files.length;
	editorShuffle.disabled = !!(editorTitle.value.trim() || bodyText);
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
 * a line saying so in plain text, with a rainbow border round the folded editor. Only something written counts: blank lines,
 * spaces or an empty bullet left behind are no draft (the Save button's rule).
 */
export function refreshCollapsedHint() {
	const waiting = !!(!isEmptyMarkdown(state.draft.body) || state.draft.title.trim() || state.draft.files.length);
	editorHint.classList.toggle("editor__hint-text--draft", waiting);
	document.getElementById("editor")?.classList.toggle("editor--draft", waiting);
	// The editor is out of sight while folded, so the Notepad tab wears the rainbow instead.
	const tab = document.getElementById("tab-notepad");
	if (tab) {
		tab.classList.toggle("tabs__tab--draft", waiting);
		tab.title = waiting ? "Notepad: a draft is waiting" : "Notepad";
	}
	editorHint.textContent = waiting ? DRAFT_LINES[Math.floor(Math.random() * DRAFT_LINES.length)] : "Start typing here...";
}
