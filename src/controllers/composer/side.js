// Split in the Notepad: a card beside the writing, to read while writing.
// The pane starts hidden; the Split button in the bar shows it (the card being
// written first) or hides it. Another card can be chosen in it (its finder,
// or a [[link]] in what it shows), but nothing there opens a card's page: the
// pane only shows. Loaded on first use (controllers/composer/composer.js).
import { notesMatching } from "../../models/search.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { editor, editorBody, editorTitle } from "../../views/composer/elements.js";
import { drawSideCard, drawSideResults } from "../../views/composer/side.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $ } from "../../views/dom.js";

const side = $("#editor-side");
const splitBtn = $("#editor-split");
const pick = $("#editor-side-pick");
const find = $("#editor-side-find");
const q = $("#editor-side-q");
const card = $("#editor-side-card");
const more = $("#editor-side-more");
const menu = $("#editor-side-menu");

function openMenu(on) {
	menu.hidden = !on;
	more.setAttribute("aria-expanded", String(on));
	if (on) menu.querySelector("button").focus({ preventScroll: true });
}

let shownId = "";

const noteOf = (id) => state.notes.find((n) => n.id === id) || null;

/** The card as it reads now: the one being written shows what is typed so far. */
function current(id) {
	const n = noteOf(id);
	if (!n || !state.editing || state.editing.id !== id) return n;
	return { ...n, title: editorTitle.value.trim(), body: editorBody.getMarkdown() };
}

function setOpen(on) {
	side.hidden = !on;
	editor.classList.toggle("editor--split", on);
	splitBtn.setAttribute("aria-pressed", String(on));
	splitBtn.title = on ? "Hide the card beside" : "Show a card beside";
	splitBtn.setAttribute("aria-label", splitBtn.title);
}

function openFind(on, { focus = true } = {}) {
	find.hidden = !on;
	pick.setAttribute("aria-expanded", String(on));
	if (!on) return;
	q.value = "";
	drawSideResults(state.notes, shownId);
	if (focus) q.focus({ preventScroll: true });
}

/** Shows card `id` in the pane, opening it. */
export function showBeside(id) {
	const n = noteOf(id);
	if (!n) return;
	shownId = id;
	setOpen(true);
	openFind(false);
	drawSideCard(current(id));
}

/** The Split button: the pane on (the card being written, or a choice of cards) or off. */
export function toggleSplit() {
	if (!side.hidden) return closeSide();
	setOpen(true);
	const first = shownId || (state.editing && state.editing.id) || "";
	if (first && noteOf(first)) showBeside(first);
	else {
		shownId = "";
		drawSideCard(null);
		openFind(true);
	}
}

export function closeSide() {
	clearTimeout(liveTimer);
	openMenu(false);
	setOpen(false);
	openFind(false, { focus: false });
}

/** The Notepad shuts: the next one starts without a card beside. */
export function resetSide() {
	closeSide();
	shownId = "";
	card.replaceChildren();
	card.removeAttribute("data-id");
}

// Writing in the card that is shown beside: the pane follows, after a pause.
let liveTimer = 0;
export function editorChanged() {
	if (side.hidden || !shownId || !state.editing || state.editing.id !== shownId) return;
	clearTimeout(liveTimer);
	liveTimer = setTimeout(() => {
		const n = current(shownId);
		if (n && !side.hidden) drawSideCard(n);
	}, 400);
}

let wired = false;
export function initSide() {
	if (wired) return;
	wired = true;
	pick.addEventListener("click", () => openFind(find.hidden));
	const close = () => {
		closeSide();
		splitBtn.focus({ preventScroll: true });
	};
	$("#editor-side-close").addEventListener("click", close);
	// A phone's More: the same two choices, out of the way of the card.
	more.addEventListener("click", () => openMenu(menu.hidden));
	menu.addEventListener("click", (e) => {
		const action = e.target.closest("[data-side-action]")?.dataset.sideAction;
		if (!action) return;
		openMenu(false);
		if (action === "pick") openFind(true);
		else close();
	});
	menu.addEventListener("keydown", (e) => {
		if (e.key !== "Escape") return;
		// Only the menu closes, not the Notepad.
		e.stopPropagation();
		openMenu(false);
		more.focus({ preventScroll: true });
	});
	document.addEventListener("pointerdown", (e) => {
		if (!menu.hidden && !e.target.closest("#editor-side-more, #editor-side-menu")) openMenu(false);
	});
	let typing = 0;
	q.addEventListener("input", () => {
		cancelAnimationFrame(typing);
		typing = requestAnimationFrame(() => drawSideResults(notesMatching(state.notes, q.value), shownId));
	});
	q.addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			// Only the finder closes, not the Notepad.
			e.stopPropagation();
			if (shownId) {
				openFind(false);
				pick.focus({ preventScroll: true });
			}
		}
		if (e.key === "Enter") {
			e.preventDefault();
			const first = $("#editor-side-results [data-side-id]");
			if (first) showBeside(first.dataset.sideId);
		}
	});
	$("#editor-side-results").addEventListener("click", (e) => {
		const btn = e.target.closest("[data-side-id]");
		if (btn) showBeside(btn.dataset.sideId);
	});
	// In the card shown: a [[link]] shows its card here; any other link asks first, as in the reader.
	card.addEventListener("click", (e) => {
		const wiki = e.target.closest("a.wikilink");
		if (wiki) {
			e.preventDefault();
			if (wiki.dataset.noteId) showBeside(wiki.dataset.noteId);
			else toast(`There's no note called “${wiki.dataset.wikilink}” yet`);
			return;
		}
		const link = e.target.closest("a[href]");
		if (link) {
			e.preventDefault();
			showLinkConfirm(link.href);
		}
	});
}
