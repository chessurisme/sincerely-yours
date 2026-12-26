// The reader's notes pad: saving what's typed in it, and its pages. Each page
// is a clean sheet (models/annotation-pages.js); their numbers sit in the
// pane's header, with + for a new one.
import { report } from "../../models/problems.js";
import { FIRST_PAGE, notePages, withNewPage, withoutPage, withPageBody } from "../../models/annotation-pages.js";
import { withCopyBack } from "../../models/note-guard.js";
import { uid } from "../../models/db.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { toast } from "../../views/components/sheet.js";
import { fullDate } from "../../utils/format.js";
import { trimMarkdown } from "../../utils/markdown.js";
import { $ } from "../../views/dom.js";
import { seekReaderVideo } from "../../views/reader/article.js";
import { annotationEditor, readerAnnotation, readerMeta, readerNotes, readerNotesToggle } from "../../views/reader/elements.js";
import { setTimeSeeker } from "../../views/editor/time-seeker.js";
import { renderNotePages, setNoteSaved, setNotesHint, setNotesOpen } from "../../views/reader/notes-pane.js";
import { markDirty } from "../sync.js";
import { syncSeparatedNotes } from "./separate-notes.js";

/** The page open in the pad, as one of the note's pages (the first if it's gone). */
function openPage(n) {
	const pages = notePages(n);
	return pages.find((p) => p.id === session.annotationPage) || pages[0];
}

async function saveNote(updated, source = "notes pad") {
	let saved;
 try { saved = await saveNoteChange(updated, { base: session.annotationBase || currentReaderNote(), source }); }
 catch (e) { report("What you wrote on a card could not be saved", e, { part: "Saving" }); session.annotationFailed = true; toast("Your notes are not saved yet. Keep this page open and try again."); throw new Error("notes_save_failed"); }
 session.annotationFailed = false;
 if (session.note?.id === saved.id) { session.note = saved; session.annotationBase = saved; }
	markDirty();
	syncSeparatedNotes(saved);
}

let annotationRun = null;
async function saveAnnotation() {
 if (annotationRun) { await annotationRun; return saveAnnotation(); }
 annotationRun = saveAnnotationOnce();
 try { return await annotationRun; } finally { annotationRun = null; }
}
async function saveAnnotationOnce() {
	clearTimeout(session.annotationTimer);
	session.annotationTimer = 0;
	if (!session.note) return;
	const annotation = trimMarkdown(annotationEditor.getMarkdown());
	// Build on the stored copy: a sync may have changed the card since it opened.
	const base = currentReaderNote();
	const page = openPage(base);
	if (annotation === page.body) return;
	const now = new Date().toISOString();
	const updated = { ...withPageBody(base, page.id, annotation, now), updatedAt: now };
	await saveNote(updated);
	if (session.note && session.note.id === updated.id) {
		setNoteSaved(true);
		renderNotePages();
		readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	}
}

export function flushAnnotation() {
	if (session.annotationTimer || annotationRun || session.annotationFailed) return saveAnnotation().catch(() => false);
}

let hintTimer = 0;

export function onAnnotationInput() {
	setNoteSaved(false);
	// The hint reads the whole pad, so it waits for a short pause in the typing.
	clearTimeout(hintTimer);
	hintTimer = setTimeout(setNotesHint, 250);
	clearTimeout(session.annotationTimer);
	session.annotationTimer = setTimeout(() => saveAnnotation().catch(() => {}), 600);
}

/** Puts page `id` of the open card in the pad. */
export function mountAnnotation(n, id = FIRST_PAGE) {
	session.annotationBase = n;
	 session.annotationPage = id;
	const page = openPage(n);
	session.annotationPage = page.id;
	const pages = notePages(n);
	const number = pages.findIndex((p) => p.id === page.id) + 1;
	annotationEditor.mount(page.body, {
		onChange: onAnnotationInput,
		placeholder: number > 1 ? `Page ${number}: a clean page` : "Add note",
		label: pages.length > 1 ? `Your note on this card, page ${number} of ${pages.length}` : "Your note on this card",
		// Times are links only on a YouTube card: the reader's video is the one they move.
		timecodes: !!(n.article && n.article.kind === "youtube"),
	});
	renderNotePages();
}

/** Leaving a page: one that was added and never written on goes away again. */
async function leavePage() {
	await saveAnnotation();
	const n = currentReaderNote();
	const page = openPage(n);
	if (page.id !== FIRST_PAGE && !page.body.trim()) await saveNote({ ...withoutPage(n, page.id), updatedAt: new Date().toISOString() });
}

export async function showPage(id, { focus = true } = {}) {
	if (!session.note || id === session.annotationPage) return;
	await leavePage();
	mountAnnotation(currentReaderNote(), id);
	setNoteSaved(false);
	setNotesHint();
	if (focus) annotationEditor.focus();
}

/** A clean page after the last one, opened in the pad. */
export async function addPage() {
	if (!session.note) return;
	await leavePage();
	const n = currentReaderNote();
	const last = notePages(n).at(-1);
	// The last page is still empty: that's the clean page.
	if (last.id !== FIRST_PAGE && !last.body.trim()) {
		mountAnnotation(n, last.id);
	} else {
		const id = uid();
		const now = new Date().toISOString();
		await saveNote({ ...withNewPage(n, id, now), updatedAt: now });
		mountAnnotation(currentReaderNote(), id);
	}
	setNoteSaved(false);
	setNotesHint();
	annotationEditor.focus();
}

/** A copy of the page in the pad, as a page of its own right after the last one, opened in the pad. */
export async function duplicatePage() {
	if (!session.note) return;
	await saveAnnotation();
	const n = currentReaderNote();
	const body = openPage(n).body;
	const id = uid();
	const now = new Date().toISOString();
	await saveNote({ ...withPageBody(withNewPage(n, id, now), id, body, now), updatedAt: now });
	mountAnnotation(currentReaderNote(), id);
	setNoteSaved(false);
	setNotesHint();
	annotationEditor.focus();
}

/** Deletes the page in the pad (the first page is cleared instead), and opens the one before it. */
export async function deletePage() {
	if (!session.note) return;
	clearTimeout(session.annotationTimer);
	session.annotationTimer = 0;
	const n = currentReaderNote();
	const pages = notePages(n);
	const at = pages.findIndex((p) => p.id === openPage(n).id);
	const now = new Date().toISOString();
	const updated = { ...withoutPage(n, pages[at].id), updatedAt: now };
	await saveNote(updated);
	const left = notePages(updated);
	mountAnnotation(updated, left[Math.max(0, Math.min(at - 1, left.length - 1))].id);
	setNoteSaved(false);
	setNotesHint();
}

/**
 * Brings an earlier safety copy of the open card's notes back (models/note-guard.js):
 * what's missing comes back, and nothing written now is replaced. Resolves to how many
 * pages came back.
 */
export async function bringBackCopy(copy) {
	if (!session.note) return 0;
	await saveAnnotation();
	const now = new Date().toISOString();
	const { note, added } = withCopyBack(currentReaderNote(), copy, now, uid);
	if (!added) return 0;
	await saveNote(note, "restore");
	mountAnnotation(currentReaderNote(), session.annotationPage);
	setNoteSaved(true);
	setNotesHint();
	return added;
}

export function initReaderAnnotation() {
 document.addEventListener("sy-flush-editors", flushAnnotation);
	// A time in the pad (0:45) moves the reader's video to it.
	setTimeSeeker(seekReaderVideo);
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

	const strip = $("#notes-pages");
	strip.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-page], [data-page-add]");
		if (!btn) return;
		if (btn.dataset.pageAdd != null) addPage();
		else showPage(btn.dataset.page);
	});
	strip.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		const pages = notePages(currentReaderNote());
		const at = pages.findIndex((p) => p.id === session.annotationPage);
		const next = pages[at + (e.key === "ArrowRight" ? 1 : -1)];
		if (!next) return;
		e.preventDefault();
		showPage(next.id, { focus: false }).then(() => strip.querySelector(`[data-page="${next.id}"]`)?.focus());
	});
}
