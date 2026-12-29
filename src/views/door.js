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
	// One put aside in Drafts has its own words: the current draft is free.
	for (const [id, edit] of parkedEdits) if (!edit.note && !edit.draftId) return id;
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
	// What the editor holds, not the draft: it may have come in before the
	// saved draft did, and must then take it (onReady runs renderQuickNote).
	richBody = editor.getMarkdown();
	quickNote.hidden = true;
	quickNote.value = "";
	host.hidden = false;
}

/** Called by the rich editor as it changes: the body it now holds. */
export function richQuickNoteChanged(body) {
	richBody = body;
}

export function renderQuickNote() {
	// Only while the textarea is what shows: hidden, it would hold one more copy of every photo in the draft.
	// A draft with photos waits for the rich editor: as plain text it is megabytes of letters.
	const photos = !rich && state.draft.body.includes("](data:image/");
	if (!rich && !photos && quickNote.value !== state.draft.body) quickNote.value = state.draft.body;
	const hasNote = !isEmptyMarkdown(state.draft.body) || state.draft.files.length > 0;
	quickNote.readOnly = photos || !state.ready || composer.quickSaving || !!draftEditorTab();
	if (rich) {
		// A change made elsewhere (the Notepad, a save that empties the draft).
		// Only while Home shows (syncDoor calls this again on the way back) and
		// nobody is writing in the Notepad: it saves its draft as it is written,
		// and building a second editor of a long note on every pause made typing
		// in it stall. A Notepad open in another pane still shows its draft here.
		if (state.draft.body !== richBody && atDoor() && !(editor.classList.contains("editor--open") && editor.contains(document.activeElement))) {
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
 * (controllers/router.js sets .app--door, .app--cards, .app--canvas). On
 * Cards the row heads the cards and sticks at the top. The input never moves
 * while it's in use, so typing into it never loses focus. Reads no sizes: cheap on every scroll.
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

/**
 * Whether a picture is light where the words go (its middle band): white words
 * with a shadow are hard to read on a white photo, so there they turn black.
 * Read from a tiny copy; a picture that can't be read (another site's) counts as dark.
 */
function isLightPicture(image) {
	try {
		if (!image.naturalWidth) return false;
		const canvas = document.createElement("canvas");
		canvas.width = 24;
		canvas.height = 24;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		// The picture is drawn to cover, so its middle third is roughly where the phrase sits.
		const w = image.naturalWidth, h = image.naturalHeight;
		ctx.drawImage(image, w * 0.15, h * 0.25, w * 0.7, h * 0.5, 0, 0, 24, 24);
		const { data } = ctx.getImageData(0, 0, 24, 24);
		let sum = 0;
		for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
		return sum / (data.length / 4) > 170;
	} catch {
		return false;
	}
}

/** Display > Home background, put on screen. */
export function applyDoor() {
	const photo = state.homeBackgroundUrl || state.homeBackground || "";
	if (photo !== background) {
		background = photo;
		backgroundReady = !photo;
		const run = ++backgroundRun;
		showReadyPhrase();
		door.classList.remove("door--light");
		if (photo) {
			const image = new Image();
			const ready = () => {
				if (run !== backgroundRun) return;
				door.classList.toggle("door--light", isLightPicture(image));
				backgroundReady = true;
				showReadyPhrase();
			};
			image.crossOrigin = "anonymous";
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
