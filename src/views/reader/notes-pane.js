// The notes pane: Notes and Comments.
//
// Two things sit beside a card, each behind its own tab (Note, Comment): Notes, a
// free-form pad, and Comments, each tied to a passage. A song, album or
// recording has a third, first and open by default: its Lyrics (./lyrics.js). The pane's X tucks it
// away; the bar then shows a note and a comment button to bring it back on
// either one.
import { allNotesText, notePages } from "../../models/annotation-pages.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { $, $$ } from "../dom.js";
import { fillSameDay } from "./same-day.js";
import { annotationEditor, notesMenu, notesMore, reader, readerCommentCount, readerNotes, readerNotesHint, readerNotesToggle, readerSaved, readerShowComments, readerShowNotes } from "./elements.js";

/** The tick in the notes footer: shown once the note is saved, gone while there's typing to save. */
export function setNoteSaved(saved) {
	// Already showing nothing: typing doesn't touch the page on every key.
	if (!saved && !readerSaved.classList.contains("notes-saved--on") && !readerSaved.lastElementChild.textContent) return;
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
	// A dot on the Note tab when there's a note, since the folded drawer no longer shows its first line.
	$("#tab-notes").classList.toggle("notes-tabs__tab--filled", !!(first || (n && allNotesText(n).trim())));
	// The Note tab is gone: the dot shows on Cards, where an old note waits to become a card.
	$("#tab-cards").classList.toggle("notes-tabs__tab--filled", !!(n && allNotesText(n).trim()));
	readerCommentCount.textContent = count ? String(count) : "";
	$("#tab-comments-count").textContent = count ? String(count) : "";
	readerShowComments.setAttribute("aria-label", count ? `Show comments (${count})` : "Show comments");
}

export function setNotesOpen(open, { focus = true } = {}) {
	readerNotes.classList.toggle("reader__notes--open", open);
	// On a phone the quick buttons ride on top of the open drawer (styles/reader/notes-pane.css).
	reader.classList.toggle("reader--notes-up", open);
	readerNotesToggle.setAttribute("aria-expanded", String(open));
	syncNotesAccess();
	if (open && focus && session.notesTab === "notes") annotationEditor.focus();
}

const wideNotes = window.matchMedia("(min-width: 900px)");

/** Tucked away with the X. Only a computer's panel can be: on a phone the drawer is
    out of sight until the info button opens it, whatever the setting says. */
export const notesTucked = () => state.readerNotesHidden && wideNotes.matches;

export function applyNotesHidden() {
	const hidden = notesTucked();
	reader.classList.toggle("reader--no-notes", hidden);
	readerShowNotes.hidden = !hidden;
	readerShowComments.hidden = !hidden;
	applyNotesTab();
	syncNotesAccess();
}

// Hidden with the X, or folded on a phone (where nothing of it peeks out any more:
// the info button in the quick buttons opens it), the whole drawer is out of reach.
function syncNotesAccess() {
	const folded = !wideNotes.matches && !readerNotes.classList.contains("reader__notes--open");
	const gone = notesTucked() || folded;
	if (gone && readerNotes.contains(document.activeElement)) $("#reader-show-details").focus({ preventScroll: true });
	readerNotes.inert = gone;
	readerNotes.setAttribute("aria-hidden", String(gone));
}
wideNotes.addEventListener("change", applyNotesHidden);

export function applyNotesTab() {
	reader.dataset.notesTab = session.notesTab;
	$$("#notes-tabs [data-tab]").forEach((t) => {
		const on = t.dataset.tab === session.notesTab;
		t.setAttribute("aria-selected", String(on));
		t.tabIndex = on ? 0 : -1;
	});
	$("#pane-notes").hidden = session.notesTab !== "notes";
	$("#pane-lyrics").hidden = session.notesTab !== "lyrics";
	$("#pane-details").hidden = session.notesTab !== "details";
	// More (Copy, Download, …) works on both tabs: on Comment it sits over the
	// comments; on Note, back at the end of the note's toolbar.
	const tools = $("#reader-notes-tools");
	if (session.notesTab === "comments") $("#comments-tools").append(tools);
	else if (session.notesTab === "notes") {
		const dock = $("#pane-notes > .pm-dock");
		if (dock && tools.parentElement !== dock) dock.append(tools);
	}
	$("#notes-delete-page").parentElement.classList.toggle("is-off", session.notesTab !== "notes");
	$("#notes-duplicate-page").parentElement.classList.toggle("is-off", session.notesTab !== "notes");
	// The footer (pages, "Saved") belongs to the note.
	$("#reader-notes-foot").hidden = session.notesTab !== "notes";
	$("#pane-comments").hidden = session.notesTab !== "comments";
	$("#pane-cards").hidden = session.notesTab !== "cards";
	$("#pane-same-day").hidden = session.notesTab !== "same-day";
	fillSameDay();
}

export function closeNotesMenu() {
	notesMenu.hidden = true;
	notesMore.setAttribute("aria-expanded", "false");
}

/** A page's name for its button's tooltip: its first line, or "Page 2". */
function pageName(page, number) {
	const first = page.body
		.split("\n")
		.map((l) => l.replace(/^[#>*\-\s]+|\[[ xX]\]\s*/g, "").trim())
		.find(Boolean);
	return first ? `Page ${number}: ${first.length > 40 ? `${first.slice(0, 39)}…` : first}` : `Page ${number}`;
}

/** The notes' page buttons in the pane's footer (1 2 3 …, and + for a clean page). */
export function renderNotePages() {
	const strip = $("#notes-pages");
	const n = currentReaderNote();
	if (!n) return;
	const pages = notePages(n);
	strip.setAttribute("role", pages.length > 1 ? "tablist" : "group");
	const buttons = [];
	if (pages.length > 1) {
		pages.forEach((page, i) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "notes-pages__page";
			b.dataset.page = page.id;
			b.textContent = String(i + 1);
			const on = page.id === session.annotationPage;
			b.setAttribute("role", "tab");
			b.setAttribute("aria-selected", String(on));
			b.tabIndex = on ? 0 : -1;
			b.title = pageName(page, i + 1);
			b.setAttribute("aria-label", b.title);
			buttons.push(b);
		});
	}
	const add = document.createElement("button");
	add.type = "button";
	add.className = "notes-pages__add";
	add.dataset.pageAdd = "";
	add.title = "New page";
	add.setAttribute("aria-label", "New page");
	add.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-plus" /></svg>`;
	buttons.push(add);
	strip.replaceChildren(...buttons);
	// Keep the open page's number in view (the strip scrolls sideways; the reader doesn't move).
	const on = strip.querySelector('[aria-selected="true"]');
	if (on && (on.offsetLeft < strip.scrollLeft || on.offsetLeft + on.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = on.offsetLeft - 8;
	// Deleting is for a page among others; the only page is just cleared by hand.
	$("#notes-delete-page").parentElement.hidden = pages.length < 2;
}
