// What a card's menu can do, in one place: the long-press menu on the cards
// (controllers/lift-menu.js) and the "…" menu on a card in the side panel
// (controllers/card-menu.js) both run these, so they always offer the same.
import { BOARD_SIZE, togglePin } from "../models/board.js";
import { copyItem } from "../models/copied.js";
import { saveNoteChange } from "../models/note-commands.js";
import { shortId } from "../models/note-links.js";
import { isCanvas, isReadOnly, isWebArticle, noteText } from "../models/note.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { openDatePicker } from "../views/components/datepicker.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { openEditor } from "./composer/composer.js";
import { chooseCover } from "./cover.js";
import { chooseDownload } from "./downloads.js";
import { refreshCard } from "./link-cards.js";
import { confirmDeleteNote, shareNote } from "./note-actions.js";
import { go } from "./router.js";
import { openShare } from "./share-entry.js";
import { openSameSpace } from "./same-space.js";
import { startSelecting } from "./select-cards.js";
import { chooseBoxes } from "./shelf.js";
import { openInNewTab, openInSplit } from "./strip.js";
import { markDirty } from "./sync.js";

/** Gives a card a new title (empty takes the title away). */
export async function setTitle(note, title) {
	const cur = state.notes.find((n) => n.id === note.id) || note;
	const next = title.trim();
	if (next === (cur.title || "").trim()) return;
	await saveNoteChange({ ...cur, title: next, updatedAt: new Date().toISOString() }, { base: cur });
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	toast("Renamed");
}

/** Rename in a sheet: for the cards' long-press menu, where there's no row to type in. */
function renameInSheet(note) {
	const wrap = document.createElement("div");
	wrap.className = "rename-form";
	const label = document.createElement("label");
	label.htmlFor = "rename-input";
	label.className = "sr-only";
	label.textContent = "Title";
	const input = document.createElement("input");
	input.id = "rename-input";
	input.className = "rename-form__input";
	input.type = "text";
	input.maxLength = 300;
	input.value = note.title || (note.article && note.article.title) || "";
	input.placeholder = "Title";
	wrap.append(label, input);
	const save = () => setTitle(note, input.value);
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			wrap.closest(".sheet")?.querySelector(".sheet__actions .btn")?.click();
		}
	});
	showSheet({ title: "Rename", content: wrap, actions: [{ label: "Save", style: "dark", onClick: save }] });
	requestAnimationFrame(() => {
		input.focus();
		input.select();
	});
}

/** The card's ID (the first 8 letters and digits, as [[links]] use it), to the clipboard. */
async function copyId(note) {
	const id = shortId(note);
	try {
		await navigator.clipboard.writeText(id);
		toast(`ID copied: ${id}`);
	} catch (_) {
		toast(`The card's ID is ${id}`, 6000);
	}
}

/**
 * Runs a menu's `action` on `note`. `rename`, when given, types the new title
 * in place (a row in the side panel); otherwise Rename asks in a sheet.
 */
export async function runCardAction(action, note, { rename = null } = {}) {
	switch (action) {
		case "play":
			// The player (controllers/music-player.js) hears this as the reader's disc does.
			document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id: note.id } }));
			break;
		case "open":
			go(`note/${note.id}`);
			break;
		case "tab":
			openInNewTab(`note/${note.id}`);
			break;
		case "split":
			openInSplit(`note/${note.id}`);
			break;
		case "edit":
			if (isCanvas(note)) go(`canvas/${note.id}`);
			else if (!isReadOnly(note)) openEditor(note);
			break;
		case "rename":
			if (rename) rename();
			else renameInSheet(note);
			break;
		case "cover":
			if (isWebArticle(note)) chooseCover(note);
			break;
		case "box":
			chooseBoxes(note);
			break;
		case "space":
			openSameSpace(note);
			break;
		case "refresh":
			refreshCard(note.id);
			break;
		case "select":
			go("cards");
			startSelecting(note.id);
			break;
		case "download":
			chooseDownload(note);
			break;
		case "pin": {
			const result = await togglePin(note);
			if (result === "full") toast(`Home holds ${BOARD_SIZE} pinned cards. Unpin one first`);
			else {
				renderThread({ keepScroll: true });
				markDirty({ now: true });
				toast(result === "pinned" ? "Pinned to Home" : "Taken off Home");
			}
			break;
		}
		case "date":
			openDatePicker({
				date: new Date(note.createdAt),
				onSave: async (when) => {
					let updated = { ...note, createdAt: when.toISOString(), dayKey: dayKey(when), updatedAt: new Date().toISOString() };
					delete updated.editedAt;
					updated = await saveNoteChange(updated, { base: note });
					state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
					renderThread();
					markDirty({ now: true });
					toast("Date updated");
				},
			});
			break;
		case "copy": {
			// The words go to the clipboard, and the card itself waits to be
			// pasted on a canvas (a right-click or long press on an empty spot).
			const text = noteText(note);
			copyItem("card", note.id, text);
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied");
			} catch (_) {
				toast("Copied to paste on a canvas");
			}
			break;
		}
		case "copy-id":
			await copyId(note);
			break;
		case "share":
			shareNote(note);
			break;
		case "share-link":
			openShare(note);
			break;
		case "delete":
			confirmDeleteNote(note);
			break;
	}
}
