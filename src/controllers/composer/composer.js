// The editor at the bottom of the home screen (the composer): opening it for
// a new note or an edit, saving, and its buttons and keys.
import { draftBusy, saveCurrentDraft, setDraftAside, takeDraftBack } from "../../models/drafts.js";
import * as attView from "../../views/attachments.js";
import { composer, parkedEdits } from "../../models/composer-session.js";
import { uid } from "../../models/db.js";
import { bumpNote, findDuplicate } from "../../models/duplicates.js";
import { gcFiles } from "../../services/file-cleanup.js";
import { state } from "../../models/state.js";
import { canMoveInto, intoCard } from "../../models/child-cards.js";
import { shortName } from "../../models/on-this-day.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { titleFromHeading } from "../../models/note-title.js";
import { haptic } from "../../utils/haptics.js";
import { addCards, findBox } from "../../models/shelf.js";
import { pictureSources } from "../../models/space.js";
import { withVersion } from "../../models/versions.js";
import { cardLink } from "../../services/link-cards/links.js";
import { dayChipLabel, dayKey, dayLabel } from "../../utils/dates.js";
import { isEmptyMarkdown, markdownToCardHTML, parseQuoteNote, trimMarkdown } from "../../utils/markdown.js";
import { openDatePicker } from "../../views/components/datepicker.js";
import { toast } from "../../views/components/sheet.js";
import { renderComposerFiles } from "../../views/composer/attachments.js";
import { refreshCollapsedHint, refreshSave, scheduleRefreshSave } from "../../views/composer/composer.js";
import { editor, editorAtts, editorBody, editorClose, editorDate, editorOpenBtn, editorSave, editorTitle } from "../../views/composer/elements.js";
import { $, autosize } from "../../views/dom.js";
import { paintPrivate } from "../../views/private-chip.js";
import { draftEditorTab, renderQuickNote } from "../../views/door.js";
import { app } from "../../views/elements.js";
import { refreshShelf } from "../../views/shelf.js";
import { renderThread } from "../../views/thread/thread.js";
import { attachmentClick } from "../attachments.js";
import { resolveArticle } from "../link-cards.js";
import { go, parseHash } from "../router.js";
import { drawStrip } from "../../views/strip.js";
import { focusTab, focusedTab } from "../strip.js";
import { markDirty } from "../sync.js";
import { paintAiMode } from "./ai-mode.js";
import { saveDraftFiles } from "./attachments.js";
import { flushDraftSave, initDrafts, scheduleDraftSave, syncDraftsButton } from "./drafts.js";

/** The title bar's date: a calendar chip with the short date ("Oct 31"); the full one is its label. */
function showDate(when) {
	editorDate.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-calendar" /></svg><span>${dayChipLabel(when)}</span>`;
	editorDate.title = dayLabel(when);
	editorDate.setAttribute("aria-label", `Change date, ${dayLabel(when)}`);
}

/**
 * Opens the Notepad on a new note, or on `note` to edit it. `box`: a box's
 * id; the new note goes into that box when it's saved (a box's New note).
 */
let editorTurn = 0;
const scroller = editor.querySelector(".editor__body");

export function openEditor(note = null, { box = "", intoCard = "", resumed = null, focusEnd = false } = {}) {
	if (saving || composer.attaching || (!note && composer.quickSaving)) return;
	const tab = focusedTab();
	if (composer.tabId && composer.tabId !== tab?.id && !parkTabEdit(composer.tabId)) return;
	if (!note && !resumed && !freeDraft()) {
		// Its files can't be put aside: that card is brought forward instead of a second one.
		const [busy] = [...parkedEdits].find(([, p]) => !p.note && !p.draftId);
		toast("Save the new card you started first. It has files, or Drafts is full", 5000);
		return focusTab(busy);
	}
	// The same card half-written in another tab: go on from those words, not the ones before them.
	const beside = note && !resumed && [...parkedEdits.values()].find((p) => p.note?.id === note.id && !isClean(p));
	if (beside) resumed = { ...beside, snapshot: null, scrollTop: 0, returnPath: "" };
	const turn = ++editorTurn;
	composer.tabId = tab?.id || "";
	// A card opened afresh keeps its words as they were in Earlier copies once, on its first autosave.
	composer.autosaved = !!resumed?.autosaved;
	composer.returnPath = resumed?.returnPath || tab?.path || "";
	if (beside) resumed.autosaved = composer.autosaved = false;
	composer.intoBox = note ? "" : (resumed?.intoBox || box);
	composer.intoCard = note ? "" : (resumed?.intoCard || intoCard);
	if (parseHash().path !== "editor") {
		composer.routePushed = true;
		go("editor");
	}
	state.editing = note;
	composer.when = resumed?.when || (note ? new Date(note.createdAt) : new Date());
	composer.aiLocked = resumed ? !!resumed.aiLocked : !!(note && note.aiLocked);
	paintAiMode();
	// Editing a private card: the Notepad turns black, like an incognito window.
	paintPrivate(editor, $("#editor-private"), note);
	showDate(composer.when);
	editorTitle.value = resumed?.title ?? (note ? note.title || "" : state.draft.title);
	autosize(editorTitle);
	const ready = editorBody.mount(resumed?.body ?? (note ? note.body : state.draft.body), {
		onChange: () => {
			scheduleRefreshSave();
			scheduleDraftSave();
			scheduleAutosave();
		},
		sortChecked: !!(note && note.sortChecked),
		snapshot: resumed?.snapshot,
	});
	// The files below are drawn (and Save checked) before the editor's code may
	// have arrived, when the text still reads as empty. Check Save again once the
	// text is in, or a draft opened on a cold load shows its words and a dead Save.
	Promise.resolve(ready).then(() => {
		if (turn === editorTurn) refreshSave();
	});
	syncDraftsButton();
	composer.files = [...(resumed?.files || (note ? note.attachments : state.draft.files) || [])];
	renderComposerFiles();
	app.classList.remove("app--scrolled");
	editor.classList.add("editor--open");
	renderQuickNote();
	editorOpenBtn.setAttribute("aria-expanded", "true");
	ready.then(() => {
		if (turn !== editorTurn) return;
		// Measured again at its full width, now that the editor is open.
		autosize(editorTitle);
		const focusBody = () => {
			if (turn === editorTurn && focusedTab()?.id === composer.tabId && parseHash().path === "editor" && !editor.contains(document.activeElement)) {
				editorBody.focus({ atEnd: focusEnd });
			}
		};
		focusBody();
		// An expansion during textarea input can leave focus there until the new layout is ready.
		if (focusEnd && !editor.contains(document.activeElement)) requestAnimationFrame(focusBody);
		if (resumed) scroller.scrollTop = resumed.scrollTop;
	});
}

/** Whether a parked edit holds nothing its card doesn't have. */
function isClean(edit) {
	return sameWords(edit, edit.note) && !!edit.aiLocked === !!edit.note.aiLocked && +edit.when === +new Date(edit.note.createdAt);
}
function sameWords(edit, note) {
	const ids = (list) => (list || []).map((a) => a.id).join();
	return trimMarkdown(edit.body || "") === trimMarkdown(note.body || "") && (edit.title || "").trim() === (note.title || "") && ids(edit.files) === ids(note.attachments);
}

/**
 * The words of a new card begun in another tab leave the current draft for
 * Drafts, so the next new card starts empty. False when they can't be moved.
 */
export function freeDraft() {
	if (composer.tabId && !state.editing && composer.tabId !== focusedTab()?.id && !parkTabEdit(composer.tabId)) return false;
	const owner = [...parkedEdits.values()].find((p) => !p.note && !p.draftId);
	if (!owner || !draftBusy()) return true;
	owner.draftId = setDraftAside();
	return !!owner.draftId;
}

/** A card was saved: an edit of it put aside in another tab, with nothing of its own, takes the new words. */
function refreshParked(saved) {
	let redrawn = false;
	for (const [id, p] of parkedEdits) {
		if (p.note?.id !== saved.id || p.note === saved) continue;
		if (sameWords(p, saved)) p.note = saved;
		else if (isClean(p)) {
			const preview = p.preview?.cloneNode(true);
			const page = preview?.querySelector(".ProseMirror");
			if (page) page.innerHTML = markdownToCardHTML(saved.body || "");
			const title = preview?.querySelector(".editor__title");
			if (title) title.value = saved.title || "";
			parkedEdits.set(id, { ...p, note: saved, body: saved.body, title: saved.title || "", files: [...(saved.attachments || [])], when: new Date(saved.createdAt), aiLocked: !!saved.aiLocked, snapshot: null, preview, autosaved: false });
			redrawn = true;
		}
	}
	if (redrawn) drawStrip();
}

export function closeEditor({ skipDraftSave = false, fromHistory = false, committed = false } = {}) {
	if ((saving || composer.attaching) && !committed) return false;
	editorTurn++;
	if (!state.editing && !skipDraftSave) {
		// Nothing but blank lines or spaces is kept as no draft at all.
		const body = editorBody.snapshot() ? editorBody.getMarkdown() : state.draft.body;
		state.draft = { title: editorTitle.value.trim() ? editorTitle.value : "", body: isEmptyMarkdown(body) ? "" : body, files: state.draft.files };
		saveDraftFiles();
		saveCurrentDraft();
		refreshCollapsedHint();
	}
	if (!fromHistory && parseHash().path === "editor") {
		// The Notepad going back where it came from (a card, often): in this
		// tab, never a new one (router.js: go).
		composer.leaving = true;
		try {
			if (composer.returnPath) {
				go(composer.returnPath);
			} else if (composer.routePushed) {
				history.back();
			} else {
				go("home");
			}
		} finally {
			composer.leaving = false;
		}
	}
	state.editing = null;
	composer.tabId = "";
	composer.routePushed = false;
	composer.returnPath = "";
	composer.intoBox = "";
	composer.intoCard = "";
	composer.aiLocked = false;
	editorBody.destroy();
	attView.stopAudio();
	composer.files = [];
	editorAtts.replaceChildren();
	gcFiles(); // files added to a note and then dropped (or the edit abandoned)
	editor.classList.remove("editor--open");
	renderQuickNote();
	editorOpenBtn.setAttribute("aria-expanded", "false");
}

/** Keep an unfinished edit with its tab when another editor needs the mount. */
export function parkTabEdit(tabId) {
	if (saving || composer.attaching) return false;
	if (!editor.classList.contains("editor--open")) return true;
	// Going to another tab: the card's changes are saved now, not only kept in memory.
	autosaveNow();
	const snapshot = editorBody.snapshot();
	const preview = editor.cloneNode(true);
	preview.removeAttribute("id");
	preview.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
	preview.classList.add("pane-editor-preview");
	preview.inert = true;
	parkedEdits.set(tabId, {
		note: state.editing,
		snapshot,
		body: snapshot ? editorBody.getMarkdown() : state.editing?.body ?? state.draft.body,
		title: editorTitle.value,
		when: composer.when,
		files: composer.files.slice(),
		intoBox: composer.intoBox,
		intoCard: composer.intoCard,
		aiLocked: composer.aiLocked,
		autosaved: composer.autosaved,
		scrollTop: scroller.scrollTop,
		preview,
	});
	closeEditor({ fromHistory: true });
	return true;
}

export function resumeTabEdit(tabId, returnPath) {
	const saved = parkedEdits.get(tabId);
	if (!saved) return false;
	if (saved.note && !state.notes.some((n) => n.id === saved.note.id)) {
		parkedEdits.delete(tabId);
		return false;
	}
	if (editor.classList.contains("editor--open") && closeEditor({ fromHistory: true }) === false) return false;
	if (saved.note) {
		// Saved elsewhere since (the pane beside, another device): its words are the ones to go on from.
		const now = state.notes.find((n) => n.id === saved.note.id);
		if (now !== saved.note && isClean(saved)) refreshParked(now);
	} else {
		// This new card's words are the current draft again; another's wait in Drafts.
		const other = draftBusy() && (saved.draftId || [...parkedEdits].some(([id, p]) => id !== tabId && !p.note && !p.draftId));
		if (other) {
			const owner = [...parkedEdits].find(([id, p]) => id !== tabId && !p.note && !p.draftId)?.[1];
			const aside = setDraftAside();
			if (!aside) {
				toast("Save the other new card first. It has files, or Drafts is full", 5000);
				return false;
			}
			if (owner) owner.draftId = aside;
		}
		if (saved.draftId) takeDraftBack(saved.draftId, { title: saved.title, body: saved.body, files: saved.files.slice() });
	}
	resumeWith(tabId, returnPath);
	return true;
}

function resumeWith(tabId, returnPath) {
	const saved = parkedEdits.get(tabId);
	parkedEdits.delete(tabId);
	openEditor(saved.note, { resumed: { ...saved, returnPath } });
}

/** Whether the card open in the Notepad has changes not yet saved (its words, title or files). */
function editHasChanges() {
	const prev = state.editing;
	if (!prev || !editorBody.snapshot()) return false;
	const fileIds = (list) => (list || []).map((a) => a.id).join();
	const body = trimMarkdown(editorBody.getMarkdown());
	return body !== trimMarkdown(prev.body || "") || editorTitle.value.trim() !== (prev.title || "") || fileIds(composer.files) !== fileIds(prev.attachments) || !!composer.aiLocked !== !!prev.aiLocked;
}

/**
 * Leaving the Notepad by a route (a card opened in its tab, Home, Back): a
 * card being edited is saved first, so a change is never lost on the way.
 * (A new note's words are kept as the draft, as before.) Resolves false when
 * it can't leave yet (a save or an attachment still on its way, or a save
 * that failed: the writing stays open).
 */
export async function leaveEditor() {
	if ((saving || composer.attaching) || !editHasChanges()) return closeEditor({ fromHistory: true });
	const result = await saveNote();
	if (result === false) return false;
	if (editor.classList.contains("editor--open")) return closeEditor({ fromHistory: true });
	return true;
}

/*
 * Autosave. A card being edited is saved a moment after typing stops, when its
 * tab is put aside and when the page goes out of sight, so a switch or a closed
 * window never loses it. The Notepad stays open and nothing moves under the
 * cursor. Only the first autosave of an edit keeps an earlier copy, or every
 * pause would make one. A new note's words are kept as its draft (drafts.js).
 */
let autosaveTimer = 0;
let autosaving = null;

function scheduleAutosave() {
	if (!state.editing) return;
	clearTimeout(autosaveTimer);
	autosaveTimer = setTimeout(autosaveNow, 1500);
}

function autosaveNow() {
	clearTimeout(autosaveTimer);
	autosaveTimer = 0;
	if (saving || autosaving || composer.attaching || !editHasChanges()) return autosaving;
	const prev = state.editing;
	const body = trimMarkdown(editorBody.getMarkdown());
	// Emptied, or turned into a link card: those wait for Save, which does the rest.
	if ((isEmptyMarkdown(body) && !composer.files.length) || (body !== prev.body && !!cardLink(body) !== !!cardLink(prev.body || ""))) return null;
	const now = new Date();
	const note = { ...prev, title: editorTitle.value.trim(), body, updatedAt: now.toISOString(), editedAt: now.toISOString() };
	if (!composer.autosaved) note.versions = withVersion(prev);
	if (composer.files.length) note.attachments = composer.files.slice();
	else delete note.attachments;
	if (composer.aiLocked) note.aiLocked = true;
	else delete note.aiLocked;
	autosaving = saveNoteChange(note, { base: prev, source: "autosave" })
		.then((saved) => {
			composer.autosaved = true;
			// Still the same card in the Notepad: later changes are measured from what was saved.
			if (state.editing && state.editing.id === saved.id) state.editing = saved;
			// Put aside with its tab: its card on Cards shows the new words.
			else renderThread();
			refreshParked(saved);
			markDirty();
			return saved;
		})
		.catch(() => null)
		.finally(() => {
			autosaving = null;
		});
	return autosaving;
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

async function persistNewNote({ title, body, files, when, aiLocked = false }) {
	({ title, body } = titleFromHeading({ title, body }));
	const now = new Date();
	const duplicate = findDuplicate(state.notes, { title, body, attachments: files });
	const note = duplicate ? bumpNote(duplicate, now) : {
		id: uid(),
		title,
		body,
		createdAt: when.toISOString(),
		updatedAt: now.toISOString(),
		dayKey: dayKey(when),
		...(files.length ? { attachments: files } : {}),
		...(aiLocked ? { aiLocked: true } : {}),
	};
	const saved = await saveNoteChange(note, { base: duplicate || null, clearDraft: true });
	// A quote saved with no name under it: the AI is asked who said it (loaded only then).
	const quote = !duplicate && parseQuoteNote(saved.body);
	if (quote && !quote.author && !saved.aiLocked) void import("../quote-author.js").then((m) => m.findQuoteAuthor(saved.id)).catch(() => {});
	return { note: saved, duplicate };
}

/** A saved card's pictures go to the AI on their own; its writing never does (models/ai-auto.js). Loaded only when there is one. */
function sendPictures(note) {
	if (!note.aiLocked && pictureSources(note).length) import("../ai-fill.js").then((m) => m.autoFill(note.id)).catch(() => {});
}

/** A new link: the toast also asks why it was saved (loaded only then). False when the note isn't one. */
function sayLinkSaved(note) {
	if (!cardLink(note.body || "")) return false;
	import("../save-why.js").then((m) => m.offerWhy(note.id)).catch(() => toast("Saved to Cards"));
	return true;
}

export async function saveQuickNote() {
	if (composer.quickSaving || draftEditorTab()) return false;
	const { title, files } = state.draft;
	const trimmed = trimMarkdown(state.draft.body);
	const body = isEmptyMarkdown(trimmed) ? "" : trimmed;
	if (!body && !files.length) return false;
	composer.quickSaving = true;
	renderQuickNote();
	try {
		const { note, duplicate } = await persistNewNote({ title: title.trim(), body, files, when: new Date() });
		refreshCollapsedHint();
		renderThread({ keepScroll: true });
		markDirty({ now: true });
		if (!duplicate) {
			resolveArticle(note.id);
			sendPictures(note);
		}
		haptic("success");
		if (duplicate) toast("Already saved, so it moved to the top");
		else sayLinkSaved(note) || toast("Saved to Cards");
		return true;
	} catch {
		toast("Could not save. Your writing is still here; please try again.");
		return false;
	} finally {
		composer.quickSaving = false;
		renderQuickNote();
	}
}

async function saveOnce() {
	clearTimeout(autosaveTimer);
	await autosaving;
	let body = trimMarkdown(editorBody.getMarkdown());
	const files = composer.files.slice();
	if (isEmptyMarkdown(body)) {
		if (!files.length) return;
		body = ""; // a note of only files
	}
	const title = editorTitle.value.trim();
	const when = composer.when;
	const prev = state.editing;
	let note;
	let duplicate;
	if (prev) {
		const now = new Date();
		const fileIds = (list) => (list || []).map((a) => a.id).join();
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
		if (files.length) note.attachments = files;
		else delete note.attachments;
		// Manual or Block AI, as picked beside Attach files.
		if (composer.aiLocked) note.aiLocked = true;
		else delete note.aiLocked;
		// If the card changed to a new link, fetch it afresh.
		if (body !== prev.body && cardLink(body)) {
			delete note.article;
			delete note.linkChecked;
		}
		note = await saveNoteChange(note, { base: prev });
		refreshParked(note);
	} else {
		({ note, duplicate } = await persistNewNote({ title, body, files, when, aiLocked: composer.aiLocked }));
	}
	const boxed = prev ? "" : await putInBox(note.id);
	const carded = prev || duplicate ? "" : await putOnCard(note);
	refreshCollapsedHint();
	state.editing = null;
	editorTitle.value = "";
	closeEditor({ skipDraftSave: true, committed: true });
	haptic("success");
	renderThread();
	markDirty({ now: true });
	if (duplicate) {
		toast(boxed ? `Already saved, so it moved to the top of ${boxed}` : "Already saved, so it moved to the top");
	} else {
		if (boxed) toast(`Saved in ${boxed}`);
		else if (carded) toast(`Saved on “${carded}”`);
		else if (!prev) sayLinkSaved(note);
		resolveArticle(note.id);
		sendPictures(note);
	}
}

/** A new note opened from a card's Cards tab sits on that card. Returns the card's name, or "". */
async function putOnCard(note) {
	const parentId = composer.intoCard;
	if (!parentId || !canMoveInto(state.notes, note.id, parentId).ok) return "";
	const saved = await saveNoteChange(intoCard(state.notes, note, parentId, new Date().toISOString()), { base: note });
	document.dispatchEvent(new CustomEvent("sy-child-cards"));
	return saved ? shortName(state.notes.find((n) => n.id === parentId)) : "";
}

/** A new note opened from a box goes into it. Returns the box's name, or "" when there's none. */
async function putInBox(noteId) {
	const box = composer.intoBox && findBox(composer.intoBox);
	if (!box) return "";
	await addCards(box, [noteId]);
	refreshShelf();
	return box.name;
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

	// Out of sight (another browser tab, the app put away): keep the writing now.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "hidden" || !editor.classList.contains("editor--open")) return;
		if (state.editing) autosaveNow();
		else flushDraftSave();
	});

	editorOpenBtn.addEventListener("click", () => openEditor(null));
	initDrafts(() => openEditor(null));
	editorClose.addEventListener("click", closeEditor);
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
	});
	editorTitle.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			editorBody.focus();
		}
	});
	// A turned phone or a resized window wraps the title differently.
	window.addEventListener("resize", () => editor.classList.contains("editor--open") && autosize(editorTitle));
	document.addEventListener("keydown", (e) => {
		if (parseHash().path !== "editor" || !editor.classList.contains("editor--open")) return;
		// A menu or picker inside the Notepad that used the Escape (preventDefault) closes alone.
		if (e.key === "Escape" && !e.defaultPrevented) {
			e.preventDefault();
			closeEditor();
		}
		if (e.metaKey || e.ctrlKey) {
			if (e.key.toLowerCase() === "s") {
				e.preventDefault();
				saveNote();
			}
			if (e.key === "Enter") saveNote();
		}
	});
}
