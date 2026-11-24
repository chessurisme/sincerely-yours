// The editor at the bottom of the home screen (the composer): opening it for
// a new note or an edit, saving, and its buttons and keys.
import { saveCurrentDraft } from "../../models/drafts.js";
import * as attView from "../../views/attachments.js";
import { composer } from "../../models/composer-session.js";
import { uid } from "../../models/db.js";
import { bumpNote, findDuplicate } from "../../models/duplicates.js";
import { gcFiles } from "../../services/file-cleanup.js";
import { state } from "../../models/state.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { withVersion } from "../../models/versions.js";
import { cardLink } from "../../services/link-cards/links.js";
import { dayChipLabel, dayKey, dayLabel } from "../../utils/dates.js";
import { isEmptyMarkdown, trimMarkdown } from "../../utils/markdown.js";
import { openDatePicker } from "../../views/components/datepicker.js";
import { toast } from "../../views/components/sheet.js";
import { renderComposerFiles } from "../../views/composer/attachments.js";
import { refreshCollapsedHint, refreshSave, scheduleRefreshSave } from "../../views/composer/composer.js";
import { editor, editorAtts, editorBody, editorCheckbox, editorClose, editorDate, editorImage, editorOpenBtn, editorSave, editorShuffle, editorSplit, editorTitle } from "../../views/composer/elements.js";
import { autosize } from "../../views/dom.js";
import { app } from "../../views/elements.js";
import { renderThread } from "../../views/thread/thread.js";
import { attachmentClick } from "../attachments.js";
import { resolveArticle } from "../link-cards.js";
import { go, parseHash } from "../router.js";
import { markDirty } from "../sync.js";
import { saveDraftFiles } from "./attachments.js";
import { initDrafts, scheduleDraftSave, syncDraftsButton } from "./drafts.js";

/** The title bar's date: a calendar chip with the short date ("Oct 31"); the full one is its label. */
function showDate(when) {
	editorDate.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-calendar" /></svg><span>${dayChipLabel(when)}</span>`;
	editorDate.title = dayLabel(when);
	editorDate.setAttribute("aria-label", `Change date, ${dayLabel(when)}`);
}

// Split (a card beside the writing) is loaded the first time it is asked for.
let sideMod = null;
let sideLoading = null;
const loadSide = () =>
	(sideLoading ||= import("./side.js")
		.then((m) => {
			m.initSide();
			return (sideMod = m);
		})
		.catch((e) => {
			sideLoading = null;
			throw e;
		}));

/**
 * Opens the Notepad on a new note, or on `note` to edit it. `beside` is the id of
 * a card to show in a pane beside the writing (split): opening a card's Edit from
 * its page puts the card itself there.
 */
export function openEditor(note = null, { beside = "" } = {}) {
	if (saving) return;
	if (parseHash().path !== "editor") {
		composer.routePushed = true;
		go("editor");
	}
	state.editing = note;
	composer.when = note ? new Date(note.createdAt) : new Date();
	showDate(composer.when);
	editorTitle.value = note ? note.title || "" : state.draft.title;
	autosize(editorTitle);
	const ready = editorBody.mount(note ? note.body : state.draft.body, {
		onChange: () => {
			scheduleRefreshSave();
			scheduleDraftSave();
			sideMod?.editorChanged();
		},
		sortChecked: !!(note && note.sortChecked),
	});
	sideMod?.resetSide();
	if (beside) loadSide().then((m) => state.editing === note && m.showBeside(beside)).catch(() => {});
	syncDraftsButton();
	composer.files = [...((note ? note.attachments : state.draft.files) || [])];
	renderComposerFiles();
	app.classList.remove("app--scrolled");
	editor.classList.add("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "true");
	Promise.all([ready, new Promise((r) => setTimeout(r, 380))]).then(() => {
		// Measured again at its full width: while the editor rose it was narrower, and a long title came out too tall.
		autosize(editorTitle);
		editorBody.focus();
	});
}

export function closeEditor({ skipDraftSave = false, fromHistory = false, committed = false } = {}) {
	if (saving && !committed) return false;
	if (!state.editing && !skipDraftSave) {
		// Nothing but blank lines or spaces is kept as no draft at all.
		const body = editorBody.getMarkdown();
		state.draft = { title: editorTitle.value.trim() ? editorTitle.value : "", body: isEmptyMarkdown(body) ? "" : body, files: state.draft.files };
		saveDraftFiles();
		saveCurrentDraft();
		refreshCollapsedHint();
	}
	if (!fromHistory && parseHash().path === "editor") {
		if (composer.routePushed) {
			composer.routePushed = false;
			history.back();
		} else {
			go("home");
		}
	}
	state.editing = null;
	sideMod?.resetSide();
	editorBody.destroy();
	attView.stopAudio();
	composer.files = [];
	editorAtts.replaceChildren();
	gcFiles(); // files added to a note and then dropped (or the edit abandoned)
	editor.classList.remove("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "false");
}

let saving = null;
export function saveNote() {
 if (!saving) {
  editorSave.disabled = true;
  editor.inert = true;
  editor.setAttribute("aria-busy", "true");
  saving = saveOnce().catch(() => { toast("Could not save. Your writing is still here; please try again."); return false; }).finally(() => { saving = null; editor.inert = false; editor.removeAttribute("aria-busy"); refreshSave(); });
 }
 return saving;
}

async function saveOnce() {
	let body = trimMarkdown(editorBody.getMarkdown());
	const files = composer.files.slice();
	if (isEmptyMarkdown(body)) {
		if (!files.length) return;
		body = ""; // a note of only files
	}
	const title = editorTitle.value.trim();
	const now = new Date();
	const when = composer.when;
	const fileIds = (list) => (list || []).map((a) => a.id).join();
	const duplicate = !state.editing && findDuplicate(state.notes, { title, body, attachments: files });
	let note;
	if (state.editing) {
		const prev = state.editing;
		const changed = body !== prev.body || title !== (prev.title || "") || fileIds(files) !== fileIds(prev.attachments);
		const redated = when.toISOString() !== prev.createdAt;
		note = {
			...prev,
			title,
			body,
			createdAt: when.toISOString(),
			dayKey: dayKey(when),
			updatedAt: now.toISOString(),
		};
		if (changed) note.versions = withVersion(prev);
		// Edited text goes to the top; a new date picked here goes where it was put.
		if (redated) delete note.editedAt;
		else if (changed) note.editedAt = now.toISOString();
	} else if (duplicate) {
		// Already a card: bump that one to the top rather than make a twin.
		note = bumpNote(duplicate, now);
		note = await saveNoteChange(note, { base: duplicate, clearDraft: true });
		refreshCollapsedHint();
		editorTitle.value = "";
		closeEditor({ skipDraftSave: true, committed: true });
		renderThread();
		markDirty({ now: true });
		toast("Already saved, so it moved to the top");
		return;
	} else {
		note = {
			id: uid(),
			title,
			body,
			createdAt: when.toISOString(),
			updatedAt: now.toISOString(),
			dayKey: dayKey(when),
		};
	}
	if (files.length) note.attachments = files;
	else delete note.attachments;
	// Now just a card link (new, or edited to a new link): fetch it afresh.
	if (cardLink(note.body) && (!state.editing || note.body !== state.editing.body)) {
		delete note.article;
		delete note.linkChecked;
	}
	note = await saveNoteChange(note, { base: state.editing, clearDraft: !state.editing });
	refreshCollapsedHint();
	state.editing = null;
	editorTitle.value = "";
	closeEditor({ skipDraftSave: true, committed: true });
	renderThread();
	markDirty({ now: true });
	resolveArticle(note.id);
}

export function initComposer() {
	editorAtts.addEventListener("click", (e) => {
		const remove = e.target.closest("[data-remove]");
		if (remove) {
			composer.files = composer.files.filter((a) => a.id !== remove.dataset.remove);
			renderComposerFiles();
			saveDraftFiles();
			return;
		}
		attachmentClick(e);
	});

	editorOpenBtn.addEventListener("click", () => openEditor(null));
	initDrafts(() => openEditor(null));
	editorClose.addEventListener("click", closeEditor);
	editorSplit.addEventListener("click", () => loadSide().then((m) => m.toggleSplit()).catch(() => toast("Split could not open. Check your connection and try again.")));
	editorSave.addEventListener("click", saveNote);
	editorDate.addEventListener("click", () => {
		openDatePicker({
			date: composer.when,
			onSave: (when) => {
				composer.when = when;
				showDate(when);
				refreshSave();
			},
		});
	});
	editorTitle.addEventListener("input", () => {
		autosize(editorTitle);
		scheduleRefreshSave();
		scheduleDraftSave();
		sideMod?.editorChanged();
	});
	editorTitle.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			editorBody.focus();
		}
	});
	// The questions are read when first asked for: they aren't needed to open the app.
	editorShuffle.addEventListener("click", async () => {
		const { QUESTIONS } = await import("../../config/questions.js");
		let i;
		do {
			i = Math.floor(Math.random() * QUESTIONS.length);
		} while (QUESTIONS.length > 1 && i === state.lastQuestion);
		state.lastQuestion = i;
		editorTitle.value = QUESTIONS[i];
		autosize(editorTitle);
		refreshSave();
		editorBody.focus();
	});
	editorImage.addEventListener("click", () => editorBody.insertImage());
	editorCheckbox.addEventListener("click", () => editorBody.insertTaskList());
	// A turned phone or a resized window wraps the title differently.
	window.addEventListener("resize", () => editor.classList.contains("editor--open") && autosize(editorTitle));
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && editor.classList.contains("editor--open")) closeEditor();
		if ((e.metaKey || e.ctrlKey) && editor.classList.contains("editor--open")) {
			if (e.key.toLowerCase() === "s") {
				e.preventDefault();
				saveNote();
			}
			if (e.key === "Enter") saveNote();
		}
	});
}
