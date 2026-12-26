// Comments on passages, and pins on pictures and PDF pages: adding, writing, deleting and finding them.
import { report } from "../../models/problems.js";
import { uid } from "../../models/db.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { toast } from "../../views/components/sheet.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $$, autosize } from "../../views/dom.js";
import { reduceMotion } from "../../views/media-queries.js";
import { foundComments, renderComments, showCommentLinks } from "../../views/reader/comments.js";
import { renderReaderBody } from "../../views/reader/content.js";
import { reader, readerBody, readerComments } from "../../views/reader/elements.js";
import { paintPins, showPin } from "../../views/reader/pins.js";
import { setNotesOpen } from "../../views/reader/notes-pane.js";
import { anchorFor } from "../../views/reader/passages.js";
import { wikilinkClick } from "../note-links.js";
import { markDirty } from "../sync.js";
import { showNotesPane } from "./show-notes-pane.js";
import { syncSeparatedNotes } from "./separate-notes.js";

let commentTimer = 0;
let failedComments = null;
let saving = null;

function saveComments(comments) {
	saving = persistComments(comments).finally(() => { saving = null; });
	return saving;
}

async function persistComments(comments) {
	const base = currentReaderNote();
	if (!base) return;
	const updated = { ...base, comments, updatedAt: new Date().toISOString() };
	if (!comments.length) delete updated.comments;
	let saved;
	try { saved = await saveNoteChange(updated, { base }); session.commentFailed = false; failedComments = null; }
	catch (e) { report("A comment could not be saved", e, { part: "Saving" }); failedComments = { id: base.id, comments }; session.commentFailed = true; toast("Could not save the comment. Keep this card open and try again."); return false; }
	session.note = saved;
	session.edited = true;
	markDirty();
	syncSeparatedNotes(updated);
	// A pin's dot says its comment when pointed at: keep it current.
	paintPins(updated);
}

/** Write what's been typed into the comment boxes. */
export async function flushComments() {
	clearTimeout(commentTimer);
	commentTimer = 0;
	while (saving) if (await saving === false) return false;
	const n = currentReaderNote();
	if (!n) return;
	const retry = failedComments?.id === n.id ? failedComments.comments : null;
	let changed = !!retry;
	const now = new Date().toISOString();
	const comments = (retry || n.comments || []).map((c) => {
		const box = readerComments.querySelector(`[data-comment="${CSS.escape(c.id)}"] .comment__text`);
		const text = box ? box.value.replace(/\s+$/, "") : c.text;
		if (text === (c.text || "")) return c;
		changed = true;
		return { ...c, text, updatedAt: now };
	});
	if (changed) return saveComments(comments);
}

export async function addComment(range) {
	const anchor = anchorFor(range);
	if (!anchor) return;
	if (await flushComments() === false) return;
	const n = currentReaderNote();
	const now = new Date().toISOString();
	const c = { id: uid(), ...anchor, text: "", createdAt: now, updatedAt: now };
	if (await saveComments([...((n && n.comments) || []), c]) === false) return;
	window.getSelection().removeAllRanges();
	renderReaderBody(session.note);
	openComment(c.id, { edit: true });
}

/** A pin on a picture or PDF page (`target`, at x/y from 0 to 1): a new comment, opened in the pane to write. */
export async function addPinComment(target, x, y) {
	if (await flushComments() === false) return;
	const n = currentReaderNote();
	const now = new Date().toISOString();
	const c = { id: uid(), quote: "", pin: { target, x, y }, text: "", createdAt: now, updatedAt: now };
	if (await saveComments([...((n && n.comments) || []), c]) === false) return;
	paintPins(session.note);
	renderComments();
	openComment(c.id, { edit: true });
}

async function deleteComment(id) {
	const n = currentReaderNote();
	if (!n || !n.comments) return;
	if (await flushComments() === false) return;
	if (await saveComments(currentReaderNote().comments.filter((c) => c.id !== id)) === false) return;
	$$(`.comment-mark[data-comment="${id}"]`, readerBody).forEach((m) => m.replaceWith(...m.childNodes));
	readerBody.normalize();
	foundComments.delete(id);
	// A pin's dot goes, and the pins after it count down.
	paintPins(session.note);
	renderComments();
	toast("Comment deleted");
}

/** Show a comment in the pane (opening it if need be). */
export function openComment(id, { edit = false } = {}) {
	showNotesPane("comments");
	const li = readerComments.querySelector(`[data-comment="${CSS.escape(id)}"]`);
	if (!li) return;
	li.classList.remove("comment--flash");
	void li.offsetWidth;
	li.classList.add("comment--flash");
	// Bring the comment up to eye level (a little above the pane's middle),
	// then, for a new one, put the cursor in it.
	requestAnimationFrame(() => {
		const box = readerComments.getBoundingClientRect();
		const top = readerComments.scrollTop + li.getBoundingClientRect().top - box.top - box.height * 0.35;
		readerComments.scrollTo({ top: Math.max(0, top), behavior: reduceMotion.matches ? "auto" : "smooth" });
	});
	if (edit) setTimeout(() => editComment(li), 380);
}

function editComment(li) {
	const text = li.querySelector(".comment__text");
	if (!text || !li.isConnected) return;
	li.querySelector(".comment__preview").hidden = true;
	li.querySelector(".comment__edit").hidden = true;
	text.hidden = false;
	autosize(text);
	text.focus({ preventScroll: true });
}

/** Scroll the card to a pin's dot and make it pulse. */
function showPinOf(id) {
	if (!window.matchMedia("(min-width: 900px)").matches) setNotesOpen(false);
	showPin(id);
}

/** Scroll the card to a comment's passage and make it blink. */
function showPassage(id) {
	const mark = readerBody.querySelector(`.comment-mark[data-comment="${id}"]`);
	if (!mark) return;
	// The phone drawer covers the card; get it out of the way first.
	if (!window.matchMedia("(min-width: 900px)").matches) setNotesOpen(false);
	mark.scrollIntoView({ block: "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
	const marks = $$(`.comment-mark[data-comment="${id}"]`, readerBody);
	marks.forEach((m) => {
		m.classList.remove("comment-mark--flash");
		void m.offsetWidth;
		m.classList.add("comment-mark--flash");
	});
}

export function initReaderComments() {
	document.addEventListener("sy-flush-editors", flushComments);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) flushComments();
	});
	readerComments.addEventListener("input", (e) => {
		if (!e.target.matches(".comment__text")) return;
		autosize(e.target);
		clearTimeout(commentTimer);
		session.commentFailed = true;
		commentTimer = setTimeout(flushComments, 600);
	});
	readerComments.addEventListener("focusout", (e) => {
		if (!e.target.matches(".comment__text")) return;
		showCommentLinks(e.target);
		flushComments();
	});
	readerComments.addEventListener("click", async (e) => {
		const li = e.target.closest(".comment");
		if (!li) return;
		const link = e.target.closest(".comment__preview a[href], .comment__app-text a[href]");
		if (link) {
			e.preventDefault();
			if (await flushComments() === false || !link.isConnected || !reader.classList.contains("reader--open")) return;
			if (!wikilinkClick(e)) showLinkConfirm(link.href);
			return;
		}
		if (e.target.closest(".comment__delete")) deleteComment(li.dataset.comment);
		else if (e.target.closest(".comment__edit")) editComment(li);
		else if (e.target.closest(".comment__pin")) showPinOf(li.dataset.comment);
		else if (e.target.closest(".comment__quote")) showPassage(li.dataset.comment);
	});
	// Pointing at a comment lights up its passage, or its pin.
	readerComments.addEventListener("pointerover", (e) => {
		const li = e.target.closest(".comment");
		$$(".comment-mark--hover, .pin--hover", reader).forEach((m) => m.classList.remove("comment-mark--hover", "pin--hover"));
		if (li) $$(`.comment-mark[data-comment="${li.dataset.comment}"]`, readerBody).forEach((m) => m.classList.add("comment-mark--hover"));
		if (li) reader.querySelector(`.pin[data-pin="${CSS.escape(li.dataset.comment)}"]`)?.classList.add("pin--hover");
	});
	readerComments.addEventListener("pointerleave", () => $$(".comment-mark--hover, .pin--hover", reader).forEach((m) => m.classList.remove("comment-mark--hover", "pin--hover")));
	readerBody.addEventListener("keydown", (e) => {
		const mark = e.target.closest(".comment-mark");
		if (mark && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			openComment(mark.dataset.comment);
		}
	});
}
