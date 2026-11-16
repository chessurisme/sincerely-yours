// The reader's read / edit switch, and saving what's edited.
import { saveNoteChange } from "../../models/note-commands.js";
import { toast } from "../../views/components/sheet.js";
import { wordCount } from "../../models/note-text.js";
import { isReadOnly } from "../../models/note.js";
import { session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { withVersion } from "../../models/versions.js";
import { cardLink } from "../../services/link-cards/links.js";
import { fullDate, readingTime } from "../../utils/format.js";
import { isEmptyMarkdown, trimMarkdown } from "../../utils/markdown.js";
import { $, autosize } from "../../views/dom.js";
import { fillReader, placeReaderHead, setModeButtons, syncSortButton } from "../../views/reader/content.js";
import { readerEditor, readerMeta, readerTitleInput } from "../../views/reader/elements.js";
import { hideHlBar } from "../../views/reader/highlight-bar.js";
import { resolveArticle } from "../link-cards.js";
import { markDirty } from "../sync.js";

export async function enterEditMode({ focus = true } = {}) {
	if (!session.note || session.mode === "edit" || session.preview >= 0) return;
	const n = state.notes.find((x) => x.id === session.note.id) || session.note;
	if (isReadOnly(n)) return;
	hideHlBar();
	session.editVersioned = false;
	 session.editBase = n;
	setModeButtons("edit");
	placeReaderHead(n);
	readerTitleInput.value = n.title || "";
	autosize(readerTitleInput);
	await readerEditor.mount(n.body, { onChange: scheduleEdit, sortChecked: !!n.sortChecked });
	if (focus) readerEditor.focus();
}

/** Back to reading: save what was typed and show the card as it now reads. */
export async function leaveEditMode() {
	if (session.mode !== "edit") return;
	if ((await saveEdit()) === false) return false;
	readerEditor.destroy();
	setModeButtons("read");
	if (session.note) resolveArticle(session.note.id);
	if (session.note) fillReader(state.notes.find((x) => x.id === session.note.id) || session.note);
}

function scheduleEdit() {
	clearTimeout(session.editTimer);
	session.editTimer = setTimeout(saveEdit, 700);
}

let editRun = null;
export async function saveEdit() {
 if (editRun) { await editRun; return saveEdit(); }
 editRun = saveEditOnce();
 try { return await editRun; } finally { editRun = null; }
}
async function saveEditOnce() {
	clearTimeout(session.editTimer);
	session.editTimer = 0;
	if (!session.note || session.mode !== "edit") return;
	const body = trimMarkdown(readerEditor.getMarkdown());
	if (isEmptyMarkdown(body)) return; // a card keeps its text; emptying it doesn't save
	const base = session.editBase || state.notes.find((x) => x.id === session.note.id) || session.note;
	const title = readerTitleInput.value.trim();
	if (body === base.body && title === (base.title || "")) return;
	const now = new Date().toISOString();
	const updated = { ...base, title, body, updatedAt: now, editedAt: now };
	if (body !== base.body && cardLink(body)) {
		delete updated.article;
		delete updated.linkChecked;
	}
	if (!session.editVersioned) {
		updated.versions = withVersion(base);
		session.editVersioned = true;
	}
	let saved;
 try { saved = await saveNoteChange(updated, { base, source: "reader edit" }); }
 catch (_) { session.editFailed = true; toast("This edit is not saved yet. Keep this page open and try again."); return false; }
 session.editFailed = false;
 if (!session.note || session.note.id !== saved.id) return true;
 session.editBase = saved; session.note = saved; session.edited = true;
 markDirty();
	syncSortButton(updated);
	readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	const words = wordCount(updated);
	readerMeta.children[5].textContent = words.toLocaleString();
	readerMeta.children[7].textContent = readingTime(words);
	 return true;
}

export function initReaderEditMode() {
 document.addEventListener("sy-flush-editors", () => { if (session.editTimer) saveEdit(); });
	// The editing row sticks just under the reader's bar, however tall that is.
	const bar = document.querySelector("#reader .reader__bar");
	if (bar && "ResizeObserver" in window) {
		new ResizeObserver(() => {
			document.getElementById("reader")?.style.setProperty("--reader-bar-h", `${bar.offsetHeight}px`);
		}).observe(bar);
	}
	$("#reader-modes").addEventListener("click", (e) => {
		const btn = e.target.closest("[data-mode]");
		if (!btn) return;
		if (btn.dataset.mode === "edit") enterEditMode();
		else leaveEditMode();
	});
	$("#reader-modes").addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		e.preventDefault();
		const next = session.mode === "read" ? "edit" : "read";
		if (next === "edit") enterEditMode();
		else leaveEditMode();
		$(`#reader-modes [data-mode="${next}"]`).focus();
	});
	readerTitleInput.addEventListener("input", () => {
		autosize(readerTitleInput);
		scheduleEdit();
	});
	readerTitleInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			readerEditor.focus();
		}
	});
}
