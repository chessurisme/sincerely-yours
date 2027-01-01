// What a card's menu can do, in one place: the long-press menu on the cards
// (controllers/lift-menu.js) and the "…" menu on a card in the side panel
// (controllers/card-menu.js) both run these, so they always offer the same.
import { report } from "../models/problems.js";
import { BOARD_SIZE, togglePin } from "../models/board.js";
import { backLabel } from "../models/come-back.js";
import { copyItem } from "../models/copied.js";
import { saveNoteChange } from "../models/note-commands.js";
import { shortId } from "../models/note-links.js";
import { isCanvas, isReadOnly, isWebArticle, noteText } from "../models/note.js";
import { orbitName, orbitOn } from "../models/orbit-on.js";
import { isPrivate } from "../models/private-cards.js";
import { nowPlaying } from "../models/now-playing.js";
import { isSocialPost } from "../models/social.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { openDatePicker } from "../views/components/datepicker.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { phone } from "../views/media-queries.js";
import { isPlayable } from "../views/reader/music.js";
import { renderThread } from "../views/thread/thread.js";
import { openEditor } from "./composer/composer.js";
import { chooseCover } from "./cover.js";
import { chooseDownload } from "./downloads.js";
import { refreshCard } from "./link-cards.js";
import { deleteNote, shareNote } from "./note-actions.js";
import { go } from "./route.js";
import { openShare } from "./share-entry.js";
import { openSameSpace } from "./same-space.js";
import { startSelecting } from "./select-cards.js";
import { openInNewTab, openInSplit } from "./strip.js";
import { markDirty } from "./sync.js";

/** Gives a card a new title (empty takes the title away). */
export async function setTitle(note, title) {
	const cur = state.notes.find((n) => n.id === note.id) || note;
	const next = title.trim();
	if (next === (cur.title || "").trim()) return;
	const named = { ...cur, title: next, updatedAt: new Date().toISOString() };
	// The new name shows at once where it is in view (the reader's Cards tab and title); the rest follows the save.
	document.dispatchEvent(new CustomEvent("sy-card-renamed", { detail: { note: named } }));
	await saveNoteChange(named, { base: cur });
	renderThread({ keepScroll: true });
	// The reader's Cards tab and an open Index list the card by name too.
	document.dispatchEvent(new CustomEvent("sy-child-cards"));
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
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
	} catch (e) {
		report("A card's ID could not be copied", e, { level: "warn", part: "Copy" });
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
		case "index":
			// Loaded on first use, with the Index pages (controllers/indexes.js).
			import("./indexes.js").then((m) => m.chooseIndexes([note]));
			break;
		// A card into another card as one of its notes, a copy there, or out again (controllers/child-cards.js).
		case "into-card":
			import("./child-cards.js").then((m) => m.chooseMoveTo(note));
			break;
		case "copy-into":
			import("./child-cards.js").then((m) => m.chooseCopyInto(note));
			break;
		case "take-out":
			import("./child-cards.js").then((m) => m.takeCardOut(note));
			break;
		case "space":
			openSameSpace(note);
			break;
		case "ask":
			// Loaded on first use (src/main.js hears it).
			document.dispatchEvent(new CustomEvent("orbit:ask", { detail: { id: note.id } }));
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
		case "back":
			// Loaded on first use (controllers/come-back.js).
			import("./come-back.js").then((m) => m.chooseBackDay(note));
			break;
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
			} catch (e) {
				report("A card could not be copied for other apps", e, { level: "warn", part: "Copy" });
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
			deleteNote(note);
			break;
	}
}

/**
 * A card menu's rows, in groups, for views/components/pop-menu.js. The side
 * panel's "…", a right-click on a card and a long press all use this list, so
 * they look and read the same. Only what is done most stays in the first list
 * (fewer rows are quicker to choose from); the rest is one step away in
 * More ▸, and Share folds its two kinds. `openIn` adds New tab and Split right
 * (a computer only). `reader` leaves out what the reader's own bar already
 * has (Edit, Same Space) and what only makes sense among the cards (Select).
 * `quick` and `spread` are for the phone's sheet (models/menu-sheet.js): its
 * row of icons, and More's rows shown straight away.
 */
export function cardMenuItems(note, { openIn = false, reader = false } = {}) {
	const items = [];
	if (openIn) {
		items.push({ id: "open-in", label: "Open in", icon: "external-link", sub: [{ id: "tab", label: "New tab", key: "N" }, { id: "split", label: "Split right", key: "V" }] }, "-");
	}
	if (!reader && isPlayable(note)) items.push({ id: "play", label: nowPlaying.id === note.id ? "Stop" : "Play", key: "Y", icon: nowPlaying.id === note.id ? "stop" : "play" });
	if (!reader && (!isReadOnly(note) || isCanvas(note))) items.push({ id: "edit", label: "Edit", quick: "Edit", key: "E", icon: "square-pen" });
	const about = [];
	if (!reader) about.push({ id: "rename", label: "Rename", key: "R", icon: "pencil" }, { id: "date", label: "Change Date", key: "T", icon: "calendar" });
	if (note.article && (note.article.link || note.article.url) && !isSocialPost(note)) about.push({ id: "refresh", label: "Refresh", key: "F", icon: "refresh" });
	// The reader adds its own Choose cover, which a product has too (controllers/reader/more-menu.js).
	if (!reader && isWebArticle(note)) about.push({ id: "cover", label: "Choose cover", key: "O", icon: "image" });
	if (about.length) about.push("-");
	items.push(
		{ id: "pin", label: note.pinnedAt ? "Unpin from Home" : "Pin to Home", quick: note.pinnedAt ? "Unpin" : "Pin", key: "P", icon: note.pinnedAt ? "pin-off" : "pin" },
		{ id: "index", label: "Add to Index", key: "X", icon: "list-tree" },
		{ id: "share-as", label: "Share", quick: "Share", icon: "share-2", sub: [{ id: "share", label: "Share…", key: "H", icon: "share-2" }, { id: "share-link", label: "Link for 24 hours", key: "G", icon: "external-link" }] },
		{
			id: "more",
			label: "More",
			icon: "ellipsis",
			spread: true,
			sub: [
				{ id: "back", label: note.backOn ? "Comes back" : "Bring back on…", key: "B", icon: "calendar", ...(note.backOn ? { value: backLabel(note.backOn) } : {}) },
				...(!orbitOn() || note.aiLocked || isPrivate(note) ? [] : [{ id: "ask", label: `Ask ${orbitName()}`, key: "A", icon: "circle" }]),
				...about,
				{ id: "into-card", label: note.parentId ? "Move to another card…" : "Move into a card…", key: "M", icon: "corner-down-right" },
				{ id: "copy-into", label: "Copy into a card…", key: "J", icon: "copy-plus" },
				...(note.parentId ? [{ id: "take-out", label: "Take out of its card", key: "U", icon: "arrow-up-from-line" }] : []),
				"-",
				...(reader ? [] : [{ id: "space", label: "Same Space", key: "S", icon: "galaxy", className: "pop__item--space" }, { id: "select", label: "Select Cards", key: "L", icon: "check" }, "-"]),
				{ id: "copy", label: "Copy text", quick: "Copy", key: "C", icon: "copy" },
				{ id: "copy-id", label: "Copy ID", key: "I", icon: "clipboard", value: shortId(note) },
				{ id: "download", label: "Download", key: "W", icon: "download" },
			],
		},
		"-",
		{ id: "delete", label: "Delete", quick: "Delete", key: "D", icon: "trash", danger: true },
	);
	return items;
}

/** The rows without their icons, for the small menu: with a key letter at the end of each, an icon too was one thing more to read. The phone's sheet shows no letters, and keeps the icons. */
export const plainItems = (items) => phone.matches ? items : items.map((i) => (i === "-" || i.head ? i : { ...i, icon: undefined, sub: i.sub && plainItems(i.sub) }));
