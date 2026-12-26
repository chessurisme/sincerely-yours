// The notes pane beside a card: its Notes and Comments tabs, tucking it away
// and back, and its More menu (copy, download, or make the notes a card of
// their own).
import { report } from "../../models/problems.js";
import { db } from "../../models/db.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { $, $$ } from "../../views/dom.js";
import { annotationEditor, notesMenu, notesMore, reader, readerBody, readerNotes, readerShowComments, readerShowNotes } from "../../views/reader/elements.js";
import { applyNotesHidden, applyNotesTab, closeNotesMenu, setNotesOpen } from "../../views/reader/notes-pane.js";
import { deletePage, duplicatePage, flushAnnotation } from "./annotation.js";
import { showEarlierCopies } from "./earlier-copies.js";
import { flushComments } from "./comments.js";
import { chooseNotesDownload } from "./notes-download.js";
import { allNotesText } from "../../models/annotation-pages.js";
import { portablePictures } from "../../models/picture-layout.js";
import { wide, showNotesPane } from "./show-notes-pane.js";
import { notesToNote, notesMarkdown } from "./separate-notes.js";

function setNotesTab(tab, { focus = false } = {}) {
	session.notesTab = tab;
	applyNotesTab();
	if (focus) $(`#tab-${tab}`).focus();
}

function hideNotesPane() {
	flushAnnotation();
	flushComments();
	// On a phone the X only folds the drawer out of sight; the info button opens it again.
	if (!wide()) {
		setNotesOpen(false);
		$("#reader-show-details").focus({ preventScroll: true });
		return;
	}
	state.readerNotesHidden = true;
	setNotesOpen(false);
	$$(".comment-mark--hover", readerBody).forEach((m) => m.classList.remove("comment-mark--hover"));
	applyNotesHidden();
	db.setSetting("readerNotesHidden", true);
	// With room for the panel the bar at the foot is gone: the chevron brings it back.
	(reader.classList.contains("reader--details-panel") ? $("#reader-notes-reveal") : readerShowNotes).focus({ preventScroll: true });
}

export function initReaderNotesPane() {
	// The old Note tab is gone: this opens the Cards tab, where an old note waits to become a card.
	readerShowNotes.addEventListener("click", () => showNotesPane("cards"));
	readerShowComments.addEventListener("click", () => showNotesPane("comments"));
	$("#reader-show-details").addEventListener("click", () => {
		// On a phone it opens and folds the drawer, Details first.
		if (!wide() && session.notesTab === "details" && readerNotes.classList.contains("reader__notes--open")) {
			hideNotesPane();
			return;
		}
		showNotesPane("details");
		$("#tab-details").focus({ preventScroll: true });
	});
	$("#reader-notes-close").addEventListener("click", hideNotesPane);
	$("#reader-notes-reveal").addEventListener("click", () => {
		showNotesPane(session.notesTab || "details");
		$(`#tab-${session.notesTab || "details"}`).focus({ preventScroll: true });
	});

	notesMore.addEventListener("click", () => {
		const open = notesMenu.hidden;
		notesMenu.hidden = !open;
		notesMore.setAttribute("aria-expanded", String(open));
		if (open) notesMenu.querySelector("button").focus({ preventScroll: true });
	});
	document.addEventListener("pointerdown", (e) => {
		if (!notesMenu.hidden && !e.target.closest(".notes-head__tools")) closeNotesMenu();
	});

	notesMenu.addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-notes-action]");
		if (!btn || !session.note) return;
		closeNotesMenu();
		flushAnnotation();
		flushComments();
		const n = currentReaderNote();
		const action = btn.dataset.notesAction;
		if (action === "download") chooseNotesDownload(n);
		if (action === "extract") notesToNote(n);
		if (action === "delete-page") deletePage();
		if (action === "duplicate-page") duplicatePage();
		if (action === "count") {
			const text = (session.notesTab === "notes" ? annotationEditor.getText() : notesMarkdown(n)).trim();
			const words = text ? text.split(/\s+/).length : 0;
			toast(`${words} ${words === 1 ? "word" : "words"}, ${text.length} characters`);
		}
		if (action === "copy-text") {
			const text = (session.notesTab === "notes" ? annotationEditor.getText() : allNotesText(n)).trim();
			if (!text) return toast("Nothing to copy yet");
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied as plain text");
			} catch (e) {
				report("The notes could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		}
		if (action === "copies") showEarlierCopies(n);
		if (action === "highlights") {
			// Every highlight on the card, in the order they're in the text, as quotes.
			const list = [...(n.highlights || [])].sort((a, b) => (a.start || 0) - (b.start || 0));
			if (!list.length) return toast("No highlights on this card yet");
			const title = n.title || (n.article && n.article.title) || "";
			const text = [title && `# Highlights from ${title}`, ...list.map((h) => `> ${h.text.replace(/\n+/g, " ")}`)].filter(Boolean).join("\n\n");
			try {
				await navigator.clipboard.writeText(text);
				toast(`Copied ${list.length} highlight${list.length === 1 ? "" : "s"}`);
			} catch (e) {
				report("The notes could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		}
		if (action === "copy") {
			// For other apps: pictures at a side as <img> (models/picture-layout.js).
			const text = portablePictures(notesMarkdown(n));
			if (!text) {
				toast("Nothing to copy yet");
				return;
			}
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied");
			} catch (e) {
				report("The notes could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		}
	});
	// On a phone the tabs are what shows of the folded drawer: a tap opens it
	// on that tab, and a tap on the open tab folds it back down.
	$("#notes-tabs").addEventListener("click", (e) => {
		const tab = e.target.closest("[data-tab]");
		if (!tab) return;
		const narrow = !window.matchMedia("(min-width: 900px)").matches;
		const open = readerNotes.classList.contains("reader__notes--open");
		if (narrow && open && tab.dataset.tab === session.notesTab) {
			setNotesOpen(false);
			return;
		}
		setNotesTab(tab.dataset.tab);
		if (narrow && !open) setNotesOpen(true, { focus: tab.dataset.tab === "notes" });
	});
	$("#notes-tabs").addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		e.preventDefault();
		// Round the tabs there are (Lyrics only on songs, albums and recordings).
		const tabs = [...$("#notes-tabs").querySelectorAll("[data-tab]:not([hidden])")].map((t) => t.dataset.tab);
		const i = tabs.indexOf(session.notesTab);
		setNotesTab(tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length], { focus: true });
	});
}
