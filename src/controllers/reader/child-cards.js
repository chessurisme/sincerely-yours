// The reader's Cards tab (views/reader/child-cards.js): its Quick Note box
// (Save writes a card on this one, Focus opens the Notepad), turning an old
// note into a card, opening a note, copying its ID, Add a card, a note's
// "···", and putting the notes in a new order by dragging a grip (or with the
// arrow keys on it).
import { noted, report } from "../../models/problems.js";
import { childrenOf } from "../../models/child-cards.js";
import { putDraftAside, saveCurrentDraft } from "../../models/drafts.js";
import { childDrafts, currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { haptic } from "../../utils/haptics.js";
import { openPopMenu } from "../../views/components/pop-menu.js";
import { $ } from "../../views/dom.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { shortName } from "../../models/on-this-day.js";
import { childComposeText, childFocused, clearChildCompose, fillChildCards, setChildFocus } from "../../views/reader/child-cards.js";
import { isDrawer } from "../../views/side.js";
import { cardMenuItems, plainItems, runCardAction } from "../card-actions.js";
import { cardOf, chooseCardFor, moveNoteTo, oldNoteToCard, takeCardOut, writeCardOn } from "../child-cards.js";
import { openCardBeside } from "../strip.js";
import { resolveArticle } from "../link-cards.js";
import { freeDraft, openEditor } from "../composer/composer.js";
import { flushAnnotation, mountAnnotation } from "./annotation.js";

const find = (id) => state.notes.find((n) => n.id === id) || null;

/** A note's "···": the card's own menu (Move to another card, Copy into a card and Take out are in it). */
function noteMenu(child, anchor) {
	anchor.setAttribute("aria-expanded", "true");
	openPopMenu({
		items: plainItems(cardMenuItems(child, { openIn: !isDrawer() })),
		anchor,
		label: "Card",
		onClose: () => anchor.setAttribute("aria-expanded", "false"),
		onPick: (action) => runCardAction(action, child),
	});
}

/** The Quick Note box's words: saved as a card on this one, or carried to the Notepad. */
async function saveCompose(n) {
	const body = childComposeText().trim();
	if (!body) return;
	const saved = await writeCardOn(n.id, body).catch(noted("A note on a card could not be saved", { level: "error", part: "Saving" }, null));
	if (saved) {
		clearChildCompose();
		setChildFocus(false);
		// A lone link becomes its kind of card (an article, a recipe, a song…), as from Home's Quick Note.
		resolveArticle(saved.id);
	}
	else toast("Could not save. Your writing is still here; please try again.");
}

async function focusCompose(n) {
	const body = childComposeText().trim();
	if (body) {
		// A new card being written in another tab keeps its own words.
		freeDraft();
		// A new note in the Notepad is the current draft: one with words is put aside in Drafts first, never written over.
		const d = state.draft;
		const busy = !!((d.title || "").trim() || (d.body || "").trim() || d.files.length);
		if (busy && !(await putDraftAside())) {
			toast("Save or clear the draft in Quick Note on Home first. Your words here are kept.", 5000);
			return;
		}
		state.draft = { title: "", body, files: [] };
		await saveCurrentDraft();
	}
	clearChildCompose();
	setChildFocus(false);
	// Saved there, the card lands on this one.
	openEditor(null, { intoCard: n.id, focusEnd: true });
}

async function turnOldNote(n) {
	await flushAnnotation();
	const saved = await oldNoteToCard(n);
	// The hidden note pad would otherwise still hold the old words.
	if (saved && session.note?.id === saved.id) mountAnnotation(saved);
}

/** "make it a main card": takes it off its card, after a yes. */
function askMakeMain(n) {
	const parent = cardOf(n);
	showSheet({
		title: "Make it a main card?",
		text: `It leaves ${parent ? shortName(parent) : "its card"} and shows in your cards on its own. Its words, tags and links stay the same.`,
		actions: [
			{ label: "Make it a main card", style: "dark", onClick: () => takeCardOut(n) },
			{ label: "Cancel", style: "white" },
		],
	});
}

async function copyId(id) {
	try {
		await navigator.clipboard.writeText(id);
		haptic("tap");
		toast(`Copied ${id}`);
	} catch (e) {
		report("A card's ID could not be copied", e, { level: "warn", part: "Copy" });
		toast("Could not copy on this browser");
	}
}

// ---- Dragging a note to a new place -----------------------------------------

let drag = null;

function startDrag(e, grip) {
	const row = grip.closest(".child-cards__row");
	const list = row?.parentElement;
	if (!row || !list || e.button > 0) return;
	e.preventDefault();
	grip.setPointerCapture(e.pointerId);
	const rows = [...list.children];
	// Every size is read once, when the drag begins.
	const boxes = rows.map((r) => r.getBoundingClientRect());
	drag = { id: row.dataset.childId, row, rows, boxes, from: rows.indexOf(row), to: rows.indexOf(row), y: e.clientY, pointer: e.pointerId };
	row.classList.add("child-cards__row--dragging");
	haptic("press");
}

function moveDrag(e) {
	if (!drag || e.pointerId !== drag.pointer) return;
	const dy = e.clientY - drag.y;
	const me = drag.boxes[drag.from];
	const mid = me.top + me.height / 2 + dy;
	let to = 0;
	drag.boxes.forEach((b, i) => {
		if (i !== drag.from && mid > b.top + b.height / 2) to = i < drag.from ? i + 1 : i;
	});
	if (dy > 0) to = Math.max(to, drag.from);
	drag.to = Math.max(0, Math.min(drag.rows.length - 1, to));
	// The rows in the way step aside; the one held follows the pointer.
	drag.rows.forEach((r, i) => {
		if (i === drag.from) r.style.transform = `translateY(${dy}px)`;
		else if (drag.from < drag.to && i > drag.from && i <= drag.to) r.style.transform = `translateY(${-me.height}px)`;
		else if (drag.from > drag.to && i >= drag.to && i < drag.from) r.style.transform = `translateY(${me.height}px)`;
		else r.style.transform = "";
	});
}

async function endDrag(e, cancel = false) {
	if (!drag || e.pointerId !== drag.pointer) return;
	const { id, rows, from, to, row } = drag;
	drag = null;
	row.classList.remove("child-cards__row--dragging");
	rows.forEach((r) => (r.style.transform = ""));
	const n = currentReaderNote();
	if (cancel || !n || from === to) return;
	await moveNoteTo(n.id, id, to);
}

/** Up and down arrows on a grip move that note one place. */
async function keyMove(e) {
	const grip = e.target.closest("[data-child-grip]");
	if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
	e.preventDefault();
	const n = currentReaderNote();
	if (!n) return;
	const kids = childrenOf(state.notes, n.id);
	const at = kids.findIndex((c) => c.id === grip.dataset.childGrip);
	const to = at + (e.key === "ArrowUp" ? -1 : 1);
	if (at < 0 || to < 0 || to >= kids.length) return;
	await moveNoteTo(n.id, grip.dataset.childGrip, to);
	$(`#reader-child-cards [data-child-grip="${grip.dataset.childGrip}"]`)?.focus();
}

export function initReaderChildCards() {
	const pane = $("#reader-child-cards");
	pane.addEventListener("click", (e) => {
		const n = currentReaderNote();
		if (!n) return;
		const t = e.target;
		const copy = t.closest("[data-copy-id]");
		if (copy) return copyId(copy.dataset.copyId);
		if (t.closest("[data-child-save]")) return saveCompose(n);
		if (t.closest("[data-child-focus]")) return setChildFocus(!childFocused());
		if (t.closest("[data-child-notepad]")) return focusCompose(n);
		if (t.closest("[data-child-old-turn]")) return turnOldNote(n);
		const open = t.closest("[data-open-note]");
		if (open) return openCardBeside(open.dataset.openNote);
		if (t.closest("[data-child-make-main]")) return askMakeMain(n);
		const more = t.closest("[data-child-more]");
		if (more) {
			const child = find(more.dataset.childMore);
			if (child) noteMenu(child, more);
			return;
		}
		if (t.closest("[data-child-add]")) return chooseCardFor(n);
	});
	// Save lights up once there are words; Ctrl or Cmd + Enter saves.
	pane.addEventListener("input", (e) => {
		if (e.target.id !== "child-compose-text") return;
		const save = pane.querySelector("[data-child-save]");
		if (save) save.disabled = !e.target.value.trim();
		childDrafts[e.target.value.trim() ? "add" : "delete"](e.target.closest(".child-compose").dataset.card);
	});
	pane.addEventListener("pointerdown", (e) => {
		const grip = e.target.closest("[data-child-grip]");
		if (grip) startDrag(e, grip);
	});
	pane.addEventListener("pointermove", moveDrag);
	pane.addEventListener("pointerup", (e) => endDrag(e));
	pane.addEventListener("pointercancel", (e) => endDrag(e, true));
	pane.addEventListener("keydown", (e) => {
		// Escape leaves focus mode, and only that: the card stays open.
		if (e.key === "Escape" && childFocused()) {
			e.preventDefault();
			e.stopPropagation();
			setChildFocus(false);
			return;
		}
		if (e.target.closest?.(".child-compose") && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			const n = currentReaderNote();
			if (n) saveCompose(n);
			return;
		}
		keyMove(e);
	});
	// A card renamed (card-actions.js: setTitle): its row here, and the reader's title when it is the open card, change before the save ends.
	document.addEventListener("sy-card-renamed", (e) => {
		const note = e.detail?.note;
		if (!note || !session.note) return;
		const name = shortName(note);
		for (const row of document.querySelectorAll("#pane-cards [data-child-id]")) {
			if (row.dataset.childId !== note.id) continue;
			const label = row.querySelector(".child-cards__name");
			if (label) label.textContent = name;
		}
		if (session.note.id === note.id) {
			const title = $("#reader-title");
			if (title && note.title && document.activeElement !== title) title.textContent = note.title;
			const doc = $("#reader-doc-title");
			if (doc && title) doc.textContent = title.textContent;
		}
	});
	// A card moved in or out, or the notes put in a new order: draw the tab again.
	document.addEventListener("sy-child-cards", () => {
		const n = currentReaderNote();
		if (n && session.note) fillChildCards(n);
	});
}
