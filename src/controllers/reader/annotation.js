// The reader's notes pad: saving what's typed in it.
import { db } from "../../models/db.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { fullDate } from "../../utils/format.js";
import { trimMarkdown } from "../../utils/markdown.js";
import { annotationEditor, readerAnnotation, readerMeta, readerNotes, readerNotesToggle } from "../../views/reader/elements.js";
import { setNoteSaved, setNotesHint, setNotesOpen } from "../../views/reader/notes-pane.js";
import { markDirty } from "../sync.js";
import { syncSeparatedNotes } from "./notes-pane.js";

async function saveAnnotation() {
	clearTimeout(session.annotationTimer);
	session.annotationTimer = 0;
	if (!session.note) return;
	const annotation = trimMarkdown(annotationEditor.getMarkdown());
	// Build on the stored copy: a sync may have changed the card since it opened.
	const base = state.notes.find((n) => n.id === session.note.id) || session.note;
	if (annotation === (base.annotation || "")) return;
	const updated = { ...base, annotation, updatedAt: new Date().toISOString() };
	session.note = updated;
	state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
	await db.putNote(updated);
	markDirty();
	syncSeparatedNotes(updated);
	if (session.note && session.note.id === updated.id) {
		setNoteSaved(true);
		readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	}
}

export function flushAnnotation() {
	if (session.annotationTimer) saveAnnotation();
}

export function onAnnotationInput() {
	setNotesHint();
	setNoteSaved(false);
	clearTimeout(session.annotationTimer);
	session.annotationTimer = setTimeout(saveAnnotation, 600);
}

export function initReaderAnnotation() {
	// Leaving the note (not just moving to one of its menus) saves it right away.
	readerAnnotation.addEventListener("focusout", (e) => {
		if (!readerAnnotation.contains(e.relatedTarget)) flushAnnotation();
	});
	window.addEventListener("pagehide", flushAnnotation);
	// A phone can close the app in the background without any pagehide.
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) flushAnnotation();
	});
	readerNotesToggle.addEventListener("click", () => setNotesOpen(!readerNotes.classList.contains("reader__notes--open")));
}
