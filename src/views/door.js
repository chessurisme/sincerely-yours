// Home's Quick Note, shortcuts, pinned cards and background.
import { composer, parkedEdits } from "../models/composer-session.js";
import { doorPhrase } from "../models/door.js";
import { state } from "../models/state.js";
import { isEmptyMarkdown } from "../utils/markdown.js";
import { editor } from "./composer/elements.js";
import { $ } from "./dom.js";
import { app, home, thread, threadInner } from "./elements.js";

export const door = $("#door");
export const doorPeek = $("#door-peek");
export const quickNote = $("#door-quick-note");
const quickFocus = $("#door-focus");
const quickSave = $("#door-save");
const phrase = $("#door-phrase");
const bg = $("#door-bg");
const topbar = $(".topbar");

let background = null;
let backgroundReady = false;
let backgroundRun = 0;
let realPhrase = "";
let phraseWait = 0;

function showReadyPhrase() {
	phrase.textContent = backgroundReady && realPhrase ? realPhrase : "Sincerely Yours";
	// A photo that never finishes decoding must not keep the placeholder up.
	clearTimeout(phraseWait);
	if (!backgroundReady) {
		phraseWait = setTimeout(() => {
			backgroundReady = true;
			showReadyPhrase();
		}, 1500);
	}
}

/**
 * The background's preview: the picture alone, the words, the box and the
 * buttons put away. The eye stays, to bring them back.
 */
export function setPeek(on) {
	if (app.classList.contains("app--peek") === on) return;
	app.classList.toggle("app--peek", on);
	doorPeek.setAttribute("aria-pressed", String(on));
	doorPeek.setAttribute("aria-label", on ? "Back to home" : "Preview the background");
	doorPeek.title = on ? "Back to home" : "Preview the background";
	doorPeek.querySelector("use").setAttribute("href", on ? "#i-eye-off" : "#i-eye");
}

/** Whether home is showing the doorway now. */
export const atDoor = () => app.classList.contains("app--door");

export function draftEditorTab() {
	if (composer.tabId && !state.editing && editor.classList.contains("editor--open")) return composer.tabId;
	for (const [id, edit] of parkedEdits) if (!edit.note) return id;
	return "";
}

// Quick Note writes rich text once the editor's code is in
// (controllers/door.js: upgradeQuickNote); until then the plain textarea
// takes the words, so Home never waits for ProseMirror.
let rich = null;
let richBody = "";

/** The rich editor that now stands in for the textarea, and its host. */
export function useRichQuickNote(editor, host, options) {
	rich = { editor, host, options };
	richBody = state.draft.body;
	quickNote.hidden = true;
	host.hidden = false;
}

/** Called by the rich editor as it changes: the body it now holds. */
export function richQuickNoteChanged(body) {
	richBody = body;
}

export function renderQuickNote() {
	if (quickNote.value !== state.draft.body) quickNote.value = state.draft.body;
	const hasNote = !isEmptyMarkdown(state.draft.body) || state.draft.files.length > 0;
	quickNote.readOnly = !state.ready || composer.quickSaving || !!draftEditorTab();
	if (rich) {
		// A change made elsewhere (the Notepad, a save that empties the draft).
		if (state.draft.body !== richBody) {
			richBody = state.draft.body;
			void rich.editor.mount(richBody, rich.options);
		}
		rich.editor.setEditable(!quickNote.readOnly);
		rich.host.classList.toggle("door__rich--locked", quickNote.readOnly);
	}
	quickFocus.disabled = !state.ready || composer.quickSaving;
	quickSave.disabled = quickNote.readOnly || !hasNote;
	quickSave.parentElement.setAttribute("aria-hidden", String(!hasNote));
}

/**
 * Keeps the doorway and the search row in step with the view in front
 * (controllers/router.js sets .app--door, .app--cards, .app--shelf,
 * .app--canvas). On Cards the row heads the cards and sticks at the top; on
 * the Shelf it searches the boxes. The input never moves while it's in use,
 * so typing into it never loses focus. Reads no sizes: cheap on every scroll.
 */
export function syncDoor() {
	app.classList.toggle("app--searching", !!state.query.trim());
	const onCards = app.classList.contains("app--cards");
	if (onCards && topbar.parentElement !== thread) thread.insertBefore(topbar, threadInner);
	else if (!onCards && topbar.parentElement !== home) home.prepend(topbar);
	const on = atDoor();
	door.inert = !on;
	if (on) renderQuickNote();
	else setPeek(false);
}


// The last phrase shown, so the next open picks a different one. An app kept
// open for days used to hold one phrase the whole time, so a new one is also
// picked when the app comes back after a while away.
const PHRASE_KEY = "sy-door-phrase-last";
const AWAY_MS = 10 * 60 * 1000;
let hiddenAt = 0;

/** The words over Quick Note: a new pick for the time of day each time it's called. */
export function setPhrase() {
	let last = "";
	try {
		last = localStorage.getItem(PHRASE_KEY) || "";
	} catch (_) {
		/* no storage: a repeat now and then is fine */
	}
	realPhrase = doorPhrase({ name: state.name, not: last });
	try {
		localStorage.setItem(PHRASE_KEY, realPhrase);
	} catch (_) {
		/* private mode */
	}
	showReadyPhrase();
}

document.addEventListener("visibilitychange", () => {
	if (document.hidden) hiddenAt = Date.now();
	else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS && realPhrase) setPhrase();
});

/** Display > Home background, put on screen. */
export function applyDoor() {
	const photo = state.homeBackgroundUrl || state.homeBackground || "";
	if (photo !== background) {
		background = photo;
		backgroundReady = !photo;
		const run = ++backgroundRun;
		showReadyPhrase();
		if (photo) {
			const image = new Image();
			const ready = () => {
				if (run !== backgroundRun) return;
				backgroundReady = true;
				showReadyPhrase();
			};
			image.onload = () => image.decode().then(ready, ready);
			image.onerror = ready;
			image.src = photo;
		}
	}
	door.classList.toggle("door--photo", !!photo);
	app.classList.toggle("app--photo", !!photo);
	if (photo) bg.style.setProperty("--door-photo", `url("${photo}")`);
	else bg.style.removeProperty("--door-photo");
	doorPeek.hidden = !photo;
	if (!photo) setPeek(false);
	const value = document.getElementById("home-bg-value");
	if (value) value.textContent = state.homeBackgrounds.length
		? `${state.homeBackgrounds.length} of 20`
		: state.homeBackground ? "Your photo" : "None";
}

/** Home starts at the doorway: before the first draw, so nothing moves into place. */
export function openDoor() {
	app.classList.add("app--door");
	applyDoor();
	syncDoor();
}
