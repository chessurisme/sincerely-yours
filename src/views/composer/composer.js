// The editor's Save button and its hint when folded away.
import { composer } from "../../models/composer-session.js";
import { state } from "../../models/state.js";
import { isEmptyMarkdown, trimMarkdown } from "../../utils/markdown.js";
import { editorBody, editorHint, editorSave, editorShuffle, editorTitle } from "./elements.js";

export function refreshSave() {
	const bodyText = trimMarkdown(editorBody.getMarkdown());
	editorSave.disabled = isEmptyMarkdown(bodyText) && !composer.files.length;
	editorShuffle.disabled = !!(editorTitle.value.trim() || bodyText);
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
	editorHint.textContent = waiting ? DRAFT_LINES[Math.floor(Math.random() * DRAFT_LINES.length)] : "Start typing here...";
}
