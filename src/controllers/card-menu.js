// The "…" menu on a card in the side panel (and a right-click on its row, or
// on a card itself with a mouse): the same things as the cards' long-press
// menu (controllers/card-actions.js), in a short list with a key letter for
// each (views/components/pop-menu.js). On a computer it also opens the card in
// a new tab or a pane at the right. Rename types the new title in the row
// itself when there is a row; otherwise it asks in a sheet.
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { renameRow } from "../views/side-cards.js";
import { isDrawer, side } from "../views/side.js";
import { cardMenuItems, plainItems, runCardAction, setTitle } from "./card-actions.js";

/**
 * Opens the card menu for `note` at `place` ({ at } or { anchor }).
 * `rename`, when given, types the new title in place.
 */
export function openCardMenu(note, place, { rename = null, onClose = null } = {}) {
	openPopMenu({
		items: plainItems(cardMenuItems(note, { openIn: !isDrawer() })),
		...place,
		label: "Card",
		onClose,
		onPick: (action) => runCardAction(action, note, { rename }),
	});
}

function openFor(row, place) {
	const note = state.notes.find((n) => n.id === row.dataset.cardRow);
	if (!note) return;
	const btn = row.querySelector("[data-card-more]");
	btn.setAttribute("aria-expanded", "true");
	const current = note.title || (note.article && note.article.title) || "";
	openCardMenu(note, place, {
		onClose: () => btn.setAttribute("aria-expanded", "false"),
		rename: () => renameRow(row, current, (title) => title !== null && setTitle(note, title)),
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
