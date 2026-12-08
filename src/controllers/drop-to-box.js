// Putting a card in a box by dragging it there. A card on Cards, on a box's
// page, or in the side panel's list can be dragged (with a mouse: on a touch screen
// a held finger opens the card's menu instead) onto a box on the Shelf, a
// pinned box in the side panel, or an open box's page. The box lights while
// the card is over it, and a drop adds the card. Pinned cards in the side
// panel move by their own drag (controllers/pin-order.js), which asks here
// for the box under the pointer.
import { addCards, findBox } from "../models/shelf.js";
import { toast } from "../views/components/sheet.js";
import { openBoxId, refreshShelf } from "../views/shelf.js";
import { markDirty } from "./sync.js";

const TYPE = "application/x-sy-card";
// What can be dragged: a card on Cards or a box's page, and a card's row in the
// side panel (not the pinned ones at the top level: those move in their list).
const SOURCES = ".tile[data-id], #side-cards .side__row[data-card-row], .side__sub .side__row[data-card-row]";
const NOT_HERE = ".reader, .index-tree, .editor, #canvas, .lift, .pop, .select-bar, input, textarea, [contenteditable]";
const root = document.documentElement;

const cardId = (el) => el.dataset.id || el.dataset.cardRow;

/** The box under `el`, as { id, el }, or null: a box on the Shelf, a pinned box in the side panel, an open box's page. */
export function boxAt(el) {
	const tile = el?.closest?.("#shelf-grid [data-box], .side__box[data-box-row]");
	if (tile) return { id: tile.dataset.box || tile.dataset.boxRow, el: tile };
	const page = el?.closest?.('.box-page.page--open');
	const open = page && openBoxId();
	return open ? { id: open, el: page } : null;
}

let lit = null;
/** Lights the box a card would go into (or none). */
export function lightBox(box) {
	if (lit === (box?.el || null)) return;
	lit?.classList.remove("box-drop--over");
	lit = box?.el || null;
	lit?.classList.add("box-drop--over");
}

/** Puts the card in the box, and says so. */
export async function dropInBox(boxId, noteId) {
	lightBox(null);
	const box = findBox(boxId);
	if (!box || !noteId) return;
	const added = await addCards(box, [noteId]);
	if (!added) return toast(`Already in ${box.name}`);
	refreshShelf();
	markDirty({ now: true });
	toast(`Added to ${box.name}`);
}

export function initDropToBox() {
	// Draggable only for a mouse, and only while it's pressed: on a touch
	// screen the browser would start a drag on the hold that opens the card's menu.
	document.addEventListener(
		"pointerdown",
		(e) => {
			const src = e.target.closest?.(SOURCES);
			if (!src || e.target.closest(NOT_HERE)) return;
			src.draggable = e.pointerType === "mouse" && e.button === 0;
		},
		true,
	);
	document.addEventListener("dragstart", (e) => {
		const src = e.target.closest?.(SOURCES);
		if (!src || !src.draggable) return;
		e.dataTransfer.effectAllowed = "copy";
		e.dataTransfer.setData(TYPE, cardId(src));
		e.dataTransfer.setData("text/plain", src.textContent.trim().slice(0, 200));
		root.classList.add("card-dragging");
	});
	document.addEventListener("dragover", (e) => {
		if (!e.dataTransfer?.types.includes(TYPE)) return;
		const box = boxAt(e.target);
		lightBox(box);
		if (!box) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
	});
	document.addEventListener("drop", (e) => {
		if (!e.dataTransfer?.types.includes(TYPE)) return;
		const box = boxAt(e.target);
		if (!box) return;
		e.preventDefault();
		dropInBox(box.id, e.dataTransfer.getData(TYPE));
	});
	document.addEventListener("dragend", (e) => {
		root.classList.remove("card-dragging");
		lightBox(null);
		const src = e.target.closest?.(SOURCES);
		if (src) src.draggable = false;
	});
}
