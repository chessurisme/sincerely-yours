import { saveNoteChange } from "../../models/note-commands.js";
// The notes pane beside a card: its Notes and Comments tabs, tucking it away
// and back, and its More menu (copy, download, or make the notes a card of
// their own).
import { pinNumber, pinPlace } from "../../models/pins.js";
import { db, uid } from "../../models/db.js";
import { linkName } from "../../models/note-links.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { dayKey } from "../../utils/dates.js";
import { toast } from "../../views/components/sheet.js";
import { $, $$ } from "../../views/dom.js";
import { commentOrder } from "../../views/reader/comments.js";
import { annotationEditor, notesMenu, notesMore, reader, readerBody, readerNotes, readerShowComments, readerShowNotes } from "../../views/reader/elements.js";
import { applyNotesHidden, applyNotesTab, closeNotesMenu, setNotesOpen } from "../../views/reader/notes-pane.js";
import { markDirty } from "../sync.js";
import { deletePage, duplicatePage, flushAnnotation } from "./annotation.js";
import { showEarlierCopies } from "./earlier-copies.js";
import { flushComments } from "./comments.js";
import { chooseNotesDownload } from "./notes-download.js";
import { allNotesText } from "../../models/annotation-pages.js";
import { portablePictures } from "../../models/picture-layout.js";

function setNotesTab(tab, { focus = false } = {}) {
	session.notesTab = tab;
	applyNotesTab();
	if (focus) $(`#tab-${tab}`).focus();
}

/** Bring the pane back (if tucked away) on one of its parts. */
export function showNotesPane(tab) {
	// Only a computer's X tucks the panel away (views/reader/notes-pane.js: notesTucked).
	if (state.readerNotesHidden && wide()) {
		state.readerNotesHidden = false;
		db.setSetting("readerNotesHidden", false);
	}
	session.notesTab = tab;
	applyNotesHidden();
	setNotesOpen(true, { focus: tab === "notes" });
}

const wide = () => window.matchMedia("(min-width: 900px)").matches;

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

/** The notes, then each comment under its passage, as markdown. */
function notesMarkdown(n) {
	const parts = [];
	const notes = allNotesText(n);
	if (notes) parts.push(notes);
	for (const c of commentOrder(n)) {
		// A pin has no passage: it says which pin and where.
		if (c.pin) parts.push(`> Pin ${pinNumber(n, c.id)} · on ${pinPlace(c.pin)}`);
		else if (c.quote) parts.push(c.quote.split("\n").map((l) => `> ${l}`).join("\n"));
		if (c.text) parts.push(c.text);
	}
	return parts.join("\n\n");
}

/**
 * A card holding this card's notes and comments. It names the card in its
 * metadata ("From") and stays in step with it: later notes and comments
 * update it, and saving it out again refreshes it rather than making another.
 */
async function notesToNote(n) {
	const body = notesMarkdown(n);
	if (!body) {
		toast("There are no notes or comments to move out yet");
		return;
	}
	if (separatedNotesOf(n).length) {
		await syncSeparatedNotes(n);
		toast("The separate note is up to date");
		return;
	}
	const now = new Date();
	const note = {
		id: uid(),
		title: `Notes on ${linkName(n)}`,
		body,
		createdAt: now.toISOString(),
		updatedAt: now.toISOString(),
		dayKey: dayKey(now),
		from: n.id,
		fromNotes: true,
	};
	await saveNoteChange(note);
	session.edited = true; // the thread shows it once the reader closes
	markDirty({ now: true });
	toast("Saved as a separate note");
}

const separatedNotesOf = (n) => state.notes.filter((x) => x.fromNotes && x.from === n.id);

/** Brings the cards saved out of this one's notes up to date with them. */
export async function syncSeparatedNotes(n) {
	const body = notesMarkdown(n);
	if (!body) return; // emptied here: the separate card keeps what it had
	for (const sep of separatedNotesOf(n)) {
		const title = /^Notes on /.test(sep.title || "") ? `Notes on ${linkName(n)}` : sep.title;
		if (sep.body === body && sep.title === title) continue;
		const now = new Date().toISOString();
		let updated = { ...sep, title, body, updatedAt: now, editedAt: now };
		updated = await saveNoteChange(updated, { base: sep });
		session.edited = true;
		markDirty();
	}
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
			} catch (_) {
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
			} catch (_) {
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
			} catch (_) {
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
