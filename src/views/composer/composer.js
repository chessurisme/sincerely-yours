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

export function refreshCollapsedHint() {
	const d = state.draft.body.trim() || state.draft.title.trim();
	const n = state.draft.files.length;
	editorHint.textContent = d ? d.split("\n")[0].slice(0, 80) : n ? `${n} file${n === 1 ? "" : "s"} attached` : "Start typing here...";
}
