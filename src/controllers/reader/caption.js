// The caption under the picture open in the viewer: one sentence in place of
// its file's name (models/captions.js). A picture with no words gets one from
// the AI the first time it is opened, kept on the card from then on. A tap on
// the caption writes it over, and the AI leaves the person's words alone. A
// private card, or one locked from the AI, is never sent: "Add caption" is
// there to write one by hand.
import { report } from "../../models/problems.js";
import { withAiCaptions, withOwnCaption, captionKey, captionOf } from "../../models/captions.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { isPrivate } from "../../models/private-cards.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { blobOf } from "../../services/fill-card.js";
import { captionPicture } from "../../services/link-cards/summarize.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { captionText, describePicture, sourceOf, viewer, viewerImg } from "../../views/image-viewer.js";
import { markDirty } from "../sync.js";

const pill = $("#viewer-caption");
const form = $("#viewer-caption-form");
const input = $("#viewer-caption-input");
let shown = null; // the picture in front: { id (its card's), src, img, text }
const asking = new Set(); // pictures the AI is looking at now
const refused = new Set(); // ones it could say nothing about: not asked again until the app opens anew

const nameOf = (p) => `${p.id} ${captionKey(p.src)}`;
const noteOf = (p) => state.notes.find((n) => n.id === p.id);

const icon = (id) => `<svg class="icon icon--12" aria-hidden="true"><use href="#i-${id}" /></svg>`;

function paint() {
	const writing = asking.has(nameOf(shown));
	pill.hidden = false;
	pill.disabled = writing;
	pill.classList.toggle("viewer__caption--writing", writing);
	if (writing) {
		pill.setAttribute("aria-label", "Writing a caption");
		pill.innerHTML = "<span></span><span></span>";
		return;
	}
	if (shown.text) pill.setAttribute("aria-label", `Edit the caption: ${shown.text}`);
	else pill.removeAttribute("aria-label");
	pill.innerHTML = icon(shown.text ? "pencil" : "plus");
	pill.prepend(shown.text || "Add caption");
}

/** The caption as the card has it now, on the pill and for screen readers. */
function refresh() {
	const n = noteOf(shown);
	if (!n) return;
	shown.text = captionText(shown.img, n);
	describePicture(shown.img, n);
	viewerImg.alt = shown.img.alt;
	paint();
}

/**
 * Saves `change(note)` on a card. Newer by a hair, not dated today: it goes up to
 * Drive, but opening an old picture doesn't make its card "Edited" now.
 */
async function save(id, change, { today }) {
	const cur = state.notes.find((n) => n.id === id);
	if (!cur) return;
	const updatedAt = today ? new Date().toISOString() : new Date(Date.parse(cur.updatedAt || cur.createdAt) + 1).toISOString();
	const saved = await saveNoteChange({ ...change(cur), updatedAt }, { base: cur });
	if (session.note?.id === id) {
		session.note = saved;
		session.edited = true; // the cards are drawn again when this one closes
	}
	markDirty({ now: today });
}

/** Asks the AI for the caption of a picture opened with none. */
async function ask(p) {
	const n = noteOf(p);
	const name = nameOf(p);
	// One the person took off stays off.
	if (!n || state.offline || n.aiLocked || isPrivate(n) || captionOf(n, p.src)?.byHand || asking.has(name) || refused.has(name)) return;
	asking.add(name);
	paint();
	let text = "";
	try {
		const blob = await blobOf(p.src);
		const got = blob ? await captionPicture(blob) : { text: "", status: "empty" };
		if (got.status === "empty" || got.status === "failed") refused.add(name);
		// Locked, made private or written by hand while the AI looked: its words are let go.
		const cur = noteOf(p);
		if (got.text && cur && !cur.aiLocked && !isPrivate(cur)) {
			await save(p.id, (c) => withAiCaptions(c, { [captionKey(p.src)]: got.text }), { today: false });
			text = got.text;
		}
	} catch (e) {
		report("A picture's caption could not be written", e, { level: "warn", part: "AI" });
		// Not saved: it is asked for again the next time the picture opens.
	} finally {
		asking.delete(name);
	}
	if (viewer.hidden || !shown || nameOf(shown) !== name) return;
	refresh();
	if (text && shown.text === text) $("#viewer-caption-said").textContent = text;
}

function openForm() {
	if (!shown) return;
	input.value = shown.text;
	pill.hidden = true;
	form.hidden = false;
	viewer.classList.add("viewer--captioning");
	input.focus({ preventScroll: true });
	input.setSelectionRange(input.value.length, input.value.length);
}

function closeForm() {
	form.hidden = true;
	viewer.classList.remove("viewer--captioning");
}

/** Keeps what was typed for the picture it was typed for, when it says something new. */
async function keep(p) {
	const words = input.value.replace(/\s+/g, " ").trim();
	if (words === p.text) return;
	try {
		await save(p.id, (c) => withOwnCaption(c, p.src, words), { today: true });
	} catch (e) {
		report("Your caption could not be saved", e, { part: "Saving" });
		toast("Could not save the caption. Please try again.");
	}
}

function show(img) {
	// Another picture came in front while one was being written: its words are kept.
	leave();
	const n = currentReaderNote();
	$("#viewer-caption-said").textContent = "";
	shown = null;
	pill.hidden = true;
	if (!n) return;
	shown = { id: n.id, src: sourceOf(img, n), img, text: "" };
	refresh();
	if (!shown.text) void ask(shown);
}

function leave() {
	if (form.hidden || !shown) return;
	closeForm();
	void keep(shown);
}

export function initViewerCaption() {
	viewer.addEventListener("sy-viewer-picture", (e) => show(e.detail.img));
	new MutationObserver(() => {
		if (!viewer.hidden) return;
		leave();
		shown = null;
	}).observe(viewer, { attributes: true, attributeFilter: ["hidden"] });
	pill.addEventListener("click", openForm);
	const back = () => {
		closeForm();
		refresh();
		pill.focus({ preventScroll: true });
	};
	$("#viewer-caption-cancel").addEventListener("click", back);
	form.addEventListener("submit", async (e) => {
		e.preventDefault();
		const p = shown;
		await keep(p);
		if (shown === p) back();
	});
	input.addEventListener("keydown", (e) => {
		// The arrows move in the words, not to the next picture, and Escape closes only the box.
		if (e.key.startsWith("Arrow") || e.key === "Escape") e.stopPropagation();
		if (e.key === "Escape") back();
		else if (e.key === "Enter" && !e.isComposing) {
			e.preventDefault();
			form.requestSubmit();
		}
	});
}
