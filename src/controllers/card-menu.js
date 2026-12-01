// The "…" menu on a card in the side panel (and a right-click on its row):
// the same things as the cards' long-press menu (controllers/card-actions.js),
// in a short list with a key letter for each (views/components/pop-menu.js).
// On a computer it also opens the card in a new tab or a pane at the right.
// Rename types the new title in the row itself.
import { shortId } from "../models/note-links.js";
import { isCanvas, isReadOnly, isWebArticle } from "../models/note.js";
import { nowPlaying } from "../models/now-playing.js";
import { isSocialPost } from "../models/social.js";
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { isPlayable } from "../views/reader/music.js";
import { renameRow } from "../views/side-cards.js";
import { isDrawer, side } from "../views/side.js";
import { runCardAction, setTitle } from "./card-actions.js";

/** The menu's rows for `note`, in groups. */
function itemsFor(note) {
	const items = [];
	if (!isDrawer()) {
		items.push(
			{ id: "open-in", label: "Open in", sub: [{ id: "tab", label: "New tab", key: "N" }, { id: "split", label: "Split right", key: "V" }] },
			"-",
		);
	}
	if (isPlayable(note)) items.push({ id: "play", label: nowPlaying.id === note.id ? "Stop" : "Play", key: "Y" });
	if (!isReadOnly(note) || isCanvas(note)) items.push({ id: "edit", label: "Edit", key: "E" });
	items.push({ id: "rename", label: "Rename", key: "R" });
	if (note.article && (note.article.link || note.article.url) && !isSocialPost(note)) items.push({ id: "refresh", label: "Refresh", key: "F" });
	if (isWebArticle(note)) items.push({ id: "cover", label: "Choose cover", key: "O" });
	items.push(
		"-",
		{ id: "pin", label: note.pinnedAt ? "Unpin from Home" : "Pin to Home", key: "P" },
		{ id: "box", label: "Add to Box", key: "B" },
		{ id: "space", label: "Same Space", key: "S", className: "pop__item--space" },
		{ id: "select", label: "Select Cards", key: "L" },
		{ id: "date", label: "Change Date", key: "T" },
		"-",
		{ id: "copy", label: "Copy", key: "C" },
		{ id: "copy-id", label: "Copy ID", key: "I", value: shortId(note) },
		{ id: "download", label: "Download", key: "W" },
		{ id: "share", label: "Share", key: "H" },
		{ id: "share-link", label: "Share for 24 hours", key: "G" },
		"-",
		{ id: "delete", label: "Delete", key: "D", danger: true },
	);
	return items;
}

function openFor(row, place) {
	const note = state.notes.find((n) => n.id === row.dataset.cardRow);
	if (!note) return;
	const btn = row.querySelector("[data-card-more]");
	btn.setAttribute("aria-expanded", "true");
	openPopMenu({
		items: itemsFor(note),
		...place,
		label: "Card",
		onClose: () => btn.setAttribute("aria-expanded", "false"),
		onPick: (action) => {
			const current = note.title || (note.article && note.article.title) || "";
			runCardAction(action, note, {
				rename: () => renameRow(row, current, (title) => title !== null && setTitle(note, title)),
			});
		},
	});
}

export function initCardMenu() {
	side.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-card-more]");
		if (!btn) return;
		openFor(btn.closest("[data-card-row]"), { anchor: btn });
	});
	side.addEventListener("contextmenu", (e) => {
		const row = e.target.closest("[data-card-row]");
		if (!row || row.querySelector(".side__rename")) return;
		e.preventDefault();
		openFor(row, { at: { x: e.clientX, y: e.clientY } });
	});
}
