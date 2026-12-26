import { report } from "../../models/problems.js";
import { trapFocus } from "../../views/focus.js";
import { holdEndless } from "../../utils/motion.js";
let releaseReaderFocus = null;
// The reader (#/note/<id>): opening and closing a card, and its links,
// pictures, keys and scrolling.
import * as attView from "../../views/attachments.js";
import { currentReaderNote, readerPositions, session } from "../../models/reader-session.js";
import { isTabPath } from "../../models/tabs.js";
import { hasLyricsTab } from "../../views/reader/lyrics.js";
import { findLyricsFor } from "./lyrics.js";
import { transcriptFor } from "./transcript.js";
import { state } from "../../models/state.js";
import { isSheetOpen, toast } from "../../views/components/sheet.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $, $$ } from "../../views/dom.js";
import { closeViewer, openViewer, reopenViewer, viewer, viewerPlace } from "../../views/image-viewer.js";
import { closeBookmarks } from "../../views/reader/bar-lists.js";
import { fillReader, opensAsText } from "../../views/reader/content.js";
import { annotationEditor, notesMenu, notesMore, reader, readerAtts, readerBody, readerBookmarksPanel, readerDoc, readerLead, readerMeta, readerNotes, readerToc, readerVersions, readerVideo } from "../../views/reader/elements.js";
import { showFootnote } from "../../views/reader/footnotes.js";
import { hideHlBar, hlBar, showHlBar } from "../../views/reader/highlight-bar.js";
import { applyNotesHidden, closeNotesMenu, setNoteSaved, setNotesHint, setNotesOpen } from "../../views/reader/notes-pane.js";
import { scheduleReaderProgress } from "../../views/reader/progress.js";
import { closeToc } from "../../views/reader/bar-lists.js";
import { closeVersions } from "../../views/reader/versions.js";
import { renderThread } from "../../views/thread/thread.js";
import { attachmentClick } from "../attachments.js";
import { openLinkedNote, wikilinkClick } from "../note-links.js";
import { go, goBack, parseHash } from "../route.js";
import { openCardBeside, tabBeside } from "../strip.js";
import { copyReader, readerCopies } from "../../views/pane-copies.js";
import { hasSameDay } from "../../views/reader/same-day.js";
import { drawStrip } from "../../views/strip.js";
import { flushAnnotation, mountAnnotation } from "./annotation.js";
import { confirmRemoveBookmark } from "./bookmarks.js";
import { openComment, flushComments } from "./comments.js";
import { resetPdfView } from "../../views/reader/pdf.js";
import { resetPdfTextView } from "../../views/reader/pdf-text.js";
import { closePagePeek } from "../../views/reader/page-peek.js";
import { releasePdfDocuments } from "../../services/pdf-document.js";

function releasePdf() { closePagePeek(); resetPdfView(); resetPdfTextView(); releasePdfDocuments(); }

// What an open card covers whole.
const BEHIND = ["#thread", "#door"];

function readingPosition() {
	return {
		id: session.note?.id,
		top: readerDoc.scrollTop,
		left: readerDoc.scrollLeft,
		plainText: session.plainText,
		notesTab: session.notesTab,
		notesOpen: readerNotes.classList.contains("reader__notes--open"),
		notesWidth: reader.style.getPropertyValue("--notes-w"),
		viewer: viewerPlace(), // the picture open over the card, if any
	};
}

function rememberScroll(beside = tabBeside(session.tabId)) {
	if (!session.tabId || !session.note) return;
	readerPositions.set(session.tabId, readingPosition());
	// Its pane stays on screen beside the one in focus: it keeps showing just this.
	if (beside) copyReader(session.tabId);
}

// Another pane is about to take the reader (controllers/strip.js): its place is read
// now, before the tabs are drawn anew, since reading it after lays the page out again.
let remembered = "";
document.addEventListener("sy-reader-leaving", () => {
	if (!session.note || !session.tabId) return;
	rememberScroll(true);
	remembered = session.tabId;
});

export async function openReader(id, { tabId = "", current = () => true, refresh = false } = {}) {
	if (!current()) return;
	const n = state.notes.find((x) => x.id === id);
	if (!n) {
		go("home");
		return;
	}
	const wasOpen = reader.classList.contains("reader--open");
	const sameTab = session.tabId === tabId && session.note?.id === id;
	if (wasOpen && sameTab && session.note === n && !refresh) return;
	if (session.note) {
		if ((await flushComments()) === false || (await flushAnnotation()) === false) return false;
		if (!current()) return;
		if (!sameTab && remembered !== session.tabId) rememberScroll();
		remembered = "";
		if (session.note.id !== id) releasePdf();
	}
	const saved = wasOpen && sameTab ? readingPosition() : readerPositions.get(tabId);
	const position = saved?.id === id ? saved : null;
	// A PDF opens as its pages, or as text once Marker has read it (its Markdown kept in the note).
	session.plainText = position ? position.plainText : opensAsText(n) ? id : null;
	// A card opens on Details; only coming back to a card in its own tab keeps the tab it was left on.
	session.notesTab = position ? position.notesTab : "details";
	if (session.notesTab === "lyrics" && !hasLyricsTab(n)) session.notesTab = "details";
	if (session.notesTab === "same-day" && !hasSameDay(n)) session.notesTab = "details";
	// The Note tab is gone: a card last left on it opens on Cards, where its old note shows.
	if (session.notesTab === "notes") session.notesTab = "cards";
	session.note = n;
	session.tabId = tabId;
	readerCopies.delete(tabId);
	drawStrip();
	if (!sameTab) closeViewer(); // the tabs and the side panel stay in reach beside an open picture
	hideHlBar();
	closeToc();
	closeBookmarks();
	closeVersions();
	applyNotesHidden();
	fillReader(n);
	// The same card again (a sync redrew it) keeps its page; another starts on page 1.
	mountAnnotation(n, wasOpen && session.lastNoteId === id ? session.annotationPage : undefined);
	session.lastNoteId = id;
	findLyricsFor(n);
	transcriptFor(n);
	setNoteSaved(false);
	setNotesHint();
	if (position?.notesWidth) reader.style.setProperty("--notes-w", position.notesWidth);
	else reader.style.removeProperty("--notes-w");
	setNotesOpen(position?.notesOpen || false);
	if (!wasOpen) {
		session.returnFocus = document.activeElement;
		session.edited = false;
		reader.setAttribute("aria-hidden", "false");
		releaseReaderFocus = trapFocus(reader, { active: () => reader.getAttribute("aria-modal") !== "false" && parseHash().path.startsWith("note/") });
		reader.classList.add("reader--open");
		scheduleReaderProgress();
		// Home's endless motion (the nudge under the doorway, Same Space's colors,
		// a draft's rainbow) is held behind the card: drawing it there kept the
		// page busy all the time, for nothing anyone could see (utils/motion.js).
		BEHIND.forEach((sel) => holdEndless(document.querySelector(sel), true));
		requestAnimationFrame(() => {
			if (current() && reader.getAttribute("aria-modal") !== "false" && parseHash().path === `note/${id}`) $("#reader-close").focus({ preventScroll: true });
		});
	}
	readerDoc.scrollTo({ top: position?.top || 0, left: position?.left || 0, behavior: "instant" });
	// The picture that was open when this tab was left is open again, at the same zoom.
	if (position?.viewer && viewer.hidden) reopenViewer(position.viewer);
}

export async function closeReader({ current = () => true, restoreFocus = true } = {}) {
	if (!current() || !reader.classList.contains("reader--open")) return;
	if ((await flushComments()) === false || (await flushAnnotation()) === false) return false;
	if (!current()) return;
	rememberScroll();
	hideHlBar();
	closeViewer();
	closeVersions();
	readerVideo.replaceChildren();
	readerBody.querySelectorAll("video").forEach((v) => v.pause());
	readerBody.replaceChildren();
	releasePdf();
	readerAtts.querySelectorAll("video").forEach((v) => v.pause());
	readerAtts.replaceChildren();
	attView.stopAudio();
	closeToc();
	closeBookmarks();
	session.note = null;
	session.tabId = "";
	if (session.edited) {
		session.edited = false;
		renderThread({ keepScroll: true });
	}
	releaseReaderFocus?.(); releaseReaderFocus = null;
	reader.classList.remove("reader--open");
	reader.setAttribute("aria-hidden", "true");
	drawStrip();
	BEHIND.forEach((sel) => holdEndless(document.querySelector(sel), false));
	setNotesOpen(false);
	annotationEditor.destroy();
	if (restoreFocus && session.returnFocus?.isConnected) session.returnFocus.focus({ preventScroll: true });
	session.returnFocus = null;
}

export function initReader() {
	readerDoc.addEventListener("scroll", scheduleReaderProgress, { passive: true });
	window.addEventListener("resize", scheduleReaderProgress);
	// New content, late images and edits change the card's length.
	new ResizeObserver(scheduleReaderProgress).observe(readerDoc.querySelector(".reader__article"));

	const leave = () => {
		if (reader.getAttribute("aria-modal") === "false") {
			const previous = history.state?.syFrom;
			go(previous && isTabPath(previous) && previous !== parseHash().path ? previous : "home");
		} else goBack();
	};
	const x = $("#reader-close");
	// A phone drops the click of a tap made while the page still glides from a
	// swipe (on a canvas too), so a finger lifted on the X is the tap.
	let byTouch = 0;
	x.addEventListener("touchend", (e) => {
		const t = e.changedTouches[0];
		if (e.touches.length || !x.contains(document.elementFromPoint(t.clientX, t.clientY))) return;
		if (e.cancelable) e.preventDefault();
		byTouch = Date.now();
		leave();
	});
	x.addEventListener("click", () => Date.now() - byTouch > 600 && leave());
	document.addEventListener("keydown", (e) => {
		if (e.key !== "Escape" || e.defaultPrevented || !parseHash().path.startsWith("note/") || !reader.classList.contains("reader--open") || isSheetOpen()) return;
		if (!viewer.hidden) closeViewer();
		else if (!hlBar.hidden) {
			hideHlBar();
			getSelection().removeAllRanges();
		} else if (!readerToc.hidden) closeToc({ refocus: true });
		else if (!readerBookmarksPanel.hidden) closeBookmarks({ refocus: true });
		else if (!notesMenu.hidden) {
			closeNotesMenu();
			notesMore.focus({ preventScroll: true });
		}
		else if (!readerVersions.hidden) closeVersions({ refocus: true });
		else if (readerNotes.classList.contains("reader__notes--open")) setNotesOpen(false);
		else $("#reader-close").click();
	});
	// Both source links (under the date, and in the metadata) open the original page.
	reader.addEventListener("click", (e) => {
		const link = e.target.closest(".reader__source, .source-link");
		if (!link) return;
		e.preventDefault();
		showLinkConfirm(link.href);
	});
	readerLead.addEventListener("click", () => openViewer(readerLead));
	// A product's options open in the viewer like any picture.
	$("#reader-options").addEventListener("click", (e) => {
		const img = e.target.closest("img");
		if (img && img.src) openViewer(img);
	});
	readerAtts.addEventListener("click", (e) => {
		if (attachmentClick(e)) return;
		const img = e.target.closest(".att--image img");
		if (img && img.src) openViewer(img);
	});

	readerBody.addEventListener("click", async (e) => {
		const copy = e.target.closest(".swatch__copy");
		if (copy) {
			try {
				await navigator.clipboard.writeText(copy.dataset.color);
				toast(`Copied ${copy.dataset.color}`);
			} catch (e) {
				report("A color could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
			return;
		}
		const swatch = e.target.closest(".swatch");
		if (swatch) {
			const on = !swatch.classList.contains("swatch--active");
			$$(".swatch--active", readerBody).forEach((x) => x.classList.remove("swatch--active"));
			swatch.classList.toggle("swatch--active", on);
			return;
		}
		if (wikilinkClick(e)) return;
		const pin = e.target.closest(".bookmark-pin");
		if (pin) {
			confirmRemoveBookmark(pin.dataset.bookmark);
			return;
		}
		// A tap on a commented passage (not the end of a new selection) opens its comment.
		const commented = e.target.closest(".comment-mark");
		if (commented && window.getSelection().isCollapsed) {
			openComment(commented.dataset.comment);
			return;
		}
		const footnote = e.target.closest(".footnote-ref");
		if (footnote) {
			showFootnote(footnote);
			return;
		}
		const img = e.target.closest("img");
		if (img && !e.target.closest("a[href]")) {
			openViewer(img);
			return;
		}
		const mark = e.target.closest("mark[data-hl]");
		if (mark && !e.target.closest("a[href]") && getSelection().isCollapsed) {
			showHlBar({ id: mark.dataset.hl });
			return;
		}
		const link = e.target.closest("a[href]");
		if (!link) return;
		e.preventDefault();
		showLinkConfirm(link.href);
	});
	readerMeta.addEventListener("click", (e) => {
		const from = e.target.closest("[data-open-note]");
		if (from) {
			// A card's own card or note opens in a new tab; a [[link]]'s card moves here.
			const id = from.dataset.openNote;
			const n = currentReaderNote();
			const kin = n && (n.parentId === id || state.notes.some((x) => x.id === id && x.parentId === n.id));
			if (kin) openCardBeside(id);
			else openLinkedNote(id);
		}
		const index = e.target.closest("[data-open-index]");
		if (index) go(`index/${index.dataset.openIndex}`);
	});
}
