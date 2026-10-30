// The notes pane: Notes and Comments.
//
// Two things sit beside a card, each behind its own icon tab: Notes, a
// free-form pad, and Comments, each tied to a passage. The pane's X tucks it
// away; the bar then shows a note and a comment button to bring it back on
// either one.
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { $, $$ } from "../dom.js";
import { annotationEditor, notesMenu, notesMore, reader, readerCommentCount, readerNotes, readerNotesHint, readerNotesToggle, readerSaved, readerShowComments, readerShowNotes } from "./elements.js";

/** The tick in the notes header: shown once the note is saved, gone while there's typing to save. */
export function setNoteSaved(saved) {
	readerSaved.classList.toggle("notes-saved--on", saved);
	const label = state.offline ? "Saved on this device" : "Saved";
	if (saved) readerSaved.children[1].textContent = label; // the word stays while the tick fades out
	readerSaved.lastElementChild.textContent = saved ? label : "";
}

export function setNotesHint() {
	const first = annotationEditor.getText().split("\n").find((l) => l.trim())?.trim() || "";
	const n = currentReaderNote();
	const count = (n && n.comments ? n.comments : []).length;
	const comments = count ? `${count} comment${count === 1 ? "" : "s"}` : "";
	readerNotesHint.textContent = [first, comments].filter(Boolean).join(" · ") || "Add note";
	readerNotesHint.classList.toggle("reader__notes-hint--filled", !!(first || count));
	readerCommentCount.textContent = count ? String(count) : "";
	$("#tab-comments-count").textContent = count ? String(count) : "";
	readerShowComments.setAttribute("aria-label", count ? `Show comments (${count})` : "Show comments");
}

export function setNotesOpen(open, { focus = true } = {}) {
	readerNotes.classList.toggle("reader__notes--open", open);
	readerNotesToggle.setAttribute("aria-expanded", String(open));
	if (open && focus && session.notesTab === "notes") annotationEditor.focus();
}

export function applyNotesHidden() {
	const hidden = state.readerNotesHidden;
	reader.classList.toggle("reader--no-notes", hidden);
	readerShowNotes.hidden = !hidden;
	readerShowComments.hidden = !hidden;
	applyNotesTab();
}

export function applyNotesTab() {
	reader.dataset.notesTab = session.notesTab;
	$$("#notes-tabs [data-tab]").forEach((t) => {
		const on = t.dataset.tab === session.notesTab;
		t.setAttribute("aria-selected", String(on));
		t.tabIndex = on ? 0 : -1;
	});
	$("#pane-notes").hidden = session.notesTab !== "notes";
	$("#pane-comments").hidden = session.notesTab !== "comments";
}

export function closeNotesMenu() {
	notesMenu.hidden = true;
	notesMore.setAttribute("aria-expanded", "false");
}
