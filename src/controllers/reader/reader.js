import { trapFocus } from "../../views/focus.js";
import { holdEndless } from "../../utils/motion.js";
let releaseReaderFocus = null;
// The reader (#/note/<id>): opening and closing a card, and its links,
// pictures, keys and scrolling.
import * as attView from "../../views/attachments.js";
import { isChecklist } from "../../models/note.js";
import { session } from "../../models/reader-session.js";
import { hasLyricsTab } from "../../views/reader/lyrics.js";
import { findLyricsFor } from "./lyrics.js";
import { transcriptFor } from "./transcript.js";
import { state } from "../../models/state.js";
import { isSheetOpen, toast } from "../../views/components/sheet.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $, $$ } from "../../views/dom.js";
import { closeViewer, openViewer, viewer } from "../../views/image-viewer.js";
import { closeBookmarks } from "../../views/reader/bookmarks.js";
import { fillReader, opensAsText, setModeButtons } from "../../views/reader/content.js";
import { annotationEditor, notesMenu, notesMore, reader, readerAtts, readerBody, readerBookmarksPanel, readerDoc, readerLead, readerMeta, readerNotes, readerToc, readerVersions, readerVideo } from "../../views/reader/elements.js";
import { showFootnote } from "../../views/reader/footnotes.js";
import { hideHlBar, hlBar, showHlBar } from "../../views/reader/highlight-bar.js";
import { applyNotesHidden, closeNotesMenu, setNoteSaved, setNotesHint, setNotesOpen } from "../../views/reader/notes-pane.js";
import { scheduleReaderProgress } from "../../views/reader/progress.js";
import { closeToc } from "../../views/reader/toc.js";
import { closeVersions } from "../../views/reader/versions.js";
import { renderThread } from "../../views/thread/thread.js";
import { attachmentClick } from "../attachments.js";
import { openLinkedNote, wikilinkClick } from "../note-links.js";
import { go } from "../router.js";
import { flushAnnotation, mountAnnotation } from "./annotation.js";
import { confirmRemoveBookmark } from "./bookmarks.js";
import { openComment, flushComments } from "./comments.js";
import { enterEditMode, leaveEditMode } from "./edit-mode.js";
import { resetPdfView } from "../../views/reader/pdf.js";
import { resetPdfTextView } from "../../views/reader/pdf-text.js";
import { closePagePeek } from "../../views/reader/page-peek.js";
import { releasePdfDocuments } from "../../services/pdf-document.js";

function releasePdf() { closePagePeek(); resetPdfView(); resetPdfTextView(); releasePdfDocuments(); }

// What an open card covers whole.
const BEHIND = ["#thread", "#tabbar", "#shelf"];

export async function openReader(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) {
		go("home");
		return;
	}
	if (session.note) {
		if ((await flushComments()) === false || (await flushAnnotation()) === false || (await leaveEditMode()) === false) return false;
		if (session.note.id !== id) releasePdf();
	}
	const wasOpen = reader.classList.contains("reader--open");
	// Followed a link from one card to another: start the new one at its top.
	if (wasOpen && session.note && session.note.id !== id) readerDoc.scrollTop = 0;
	// A PDF opens as its pages, or as text once Marker has read it (its Markdown kept in the note).
	if (!wasOpen || session.plainText !== id) session.plainText = opensAsText(n) ? id : null;
	// A song, album or recording opens on its Lyrics tab; other cards never do.
	if (session.lastNoteId !== id) session.notesTab = hasLyricsTab(n) ? "lyrics" : session.notesTab === "lyrics" ? "notes" : session.notesTab;
	session.note = n;
	hideHlBar();
	closeToc();
	closeBookmarks();
	closeVersions();
	applyNotesHidden();
	setModeButtons("read");
	fillReader(n);
	if (isChecklist(n)) enterEditMode({ focus: false });
	// The same card again (a sync redrew it) keeps its page; another starts on page 1.
	mountAnnotation(n, wasOpen && session.lastNoteId === id ? session.annotationPage : undefined);
	session.lastNoteId = id;
	findLyricsFor(n);
	transcriptFor(n);
	setNoteSaved(false);
	setNotesHint();
	setNotesOpen(false);
	if (!wasOpen) {
		session.returnFocus = document.activeElement;
		readerDoc.scrollTop = 0;
		session.lastScroll = 0;
		// A card opens with its bar tucked away, so the card has the whole
		// screen; a tap at the top or a scroll up brings it back.
		reader.classList.add("reader--bar-away");
		reader.style.removeProperty("--notes-w");
		session.edited = false;
		reader.setAttribute("aria-hidden", "false");
		 releaseReaderFocus = trapFocus(reader);
		reader.classList.add("reader--open");
		// Home's endless motion (the nudge under the doorway, Same Space's colors,
		// a draft's rainbow) is held behind the card: drawing it there kept the
		// page busy all the time, for nothing anyone could see (utils/motion.js).
		BEHIND.forEach((sel) => holdEndless(document.querySelector(sel), true));
		setTimeout(() => $("#reader-close").focus({ preventScroll: true }), 50);
	}
}

export async function closeReader() {
	if (!reader.classList.contains("reader--open")) return;
	if ((await flushComments()) === false || (await flushAnnotation()) === false || (await leaveEditMode()) === false) return false;
	releasePdf();
	hideHlBar();
	closeViewer();
	closeVersions();
	readerVideo.replaceChildren();
	readerBody.querySelectorAll("video").forEach((v) => v.pause());
	readerAtts.querySelectorAll("video").forEach((v) => v.pause());
	readerAtts.replaceChildren();
	attView.stopAudio();
	hideHlBar();
	closeToc();
	closeBookmarks();
	session.note = null;
	if (session.edited) {
		session.edited = false;
		renderThread({ keepScroll: true });
	}
	releaseReaderFocus?.(); releaseReaderFocus = null;
	reader.classList.remove("reader--open");
	reader.setAttribute("aria-hidden", "true");
	BEHIND.forEach((sel) => holdEndless(document.querySelector(sel), false));
	setNotesOpen(false);
	annotationEditor.destroy();
	if (session.returnFocus && session.returnFocus.isConnected) session.returnFocus.focus({ preventScroll: true });
	session.returnFocus = null;
}

export function initReader() {
	readerDoc.addEventListener("scroll", scheduleReaderProgress, { passive: true });
	// Tabbing to close or read/edit brings the bar back.
	// Only a keyboard's focus: the reader puts focus on Close as it opens, which
	// shouldn't bring back the bar it opened with tucked away.
	$(".reader__bar").addEventListener("focusin", (e) => e.target.matches(":focus-visible") && reader.classList.remove("reader--bar-away"));
	// The bar away: a tap along the top of the screen brings it back (and does nothing else,
	// so it doesn't also open the picture under it), as does pulling down or scrolling up at the top.
	const showBar = () => reader.classList.remove("reader--bar-away");
	// The chevron in the bar tucks it away at once, for the whole screen to read on.
	$("#reader-hide-bar").addEventListener("click", (e) => {
		reader.classList.add("reader--bar-away");
		// Focus left on it would bring the bar back for a keyboard; it moves to the card.
		e.currentTarget.blur();
		readerDoc.focus({ preventScroll: true });
	});
	const barAway = () => reader.classList.contains("reader--bar-away") && session.mode !== "edit";
	readerDoc.addEventListener(
		"click",
		(e) => {
			// A real tap only (a key's "click" has no place on the screen), and never one on a button.
			if (!barAway() || e.detail === 0 || e.target.closest(".reader__bar button, .reader__bar a")) return;
			const top = readerDoc.getBoundingClientRect().top;
			if (e.clientY - top > $(".reader__bar").offsetHeight) return;
			e.preventDefault();
			e.stopPropagation();
			showBar();
		},
		true,
	);
	readerDoc.addEventListener("wheel", (e) => e.deltaY < -2 && readerDoc.scrollTop <= 0 && barAway() && showBar(), { passive: true });
	let touchY = null;
	readerDoc.addEventListener("touchstart", (e) => (touchY = readerDoc.scrollTop <= 0 ? e.touches[0].clientY : null), { passive: true });
	readerDoc.addEventListener("touchmove", (e) => touchY !== null && e.touches[0].clientY - touchY > 24 && barAway() && showBar(), { passive: true });
	window.addEventListener("resize", scheduleReaderProgress);
	// New content, late images and edits change the card's length.
	new ResizeObserver(scheduleReaderProgress).observe(readerDoc.querySelector(".reader__article"));

	$("#reader-close").addEventListener("click", () => {
		if (history.length > 1) history.back();
		else go("home");
	});
	document.addEventListener("keydown", (e) => {
		if (e.key !== "Escape" || !reader.classList.contains("reader--open") || isSheetOpen()) return;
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
			} catch (_) {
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
		if (mark && !e.target.closest("a[href]") && getSelection().isCollapsed && session.mode === "read") {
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
		if (from) openLinkedNote(from.dataset.openNote);
	});
}
