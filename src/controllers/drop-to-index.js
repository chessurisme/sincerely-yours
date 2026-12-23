// Putting a card in an Index by dragging it there. A card on Cards or in the
// side panel's list can be dragged (with a mouse: on a touch screen a held
// finger opens the card's menu instead) onto a pinned Index in the side panel,
// or onto an open Index's page. The Index lights while the card is over it, and
// a drop adds the card. Pinned cards in the side panel move by their own drag
// (controllers/pin-order.js), which asks here for the Index under the pointer.
import { addToIndex, findIndex } from "../models/indexes.js";
import { renderPins } from "../views/pins.js";
import { toast } from "../views/components/sheet.js";
import { parseHash } from "./router.js";
import { markDirty } from "./sync.js";

const TYPE = "application/x-sy-card";
// What can be dragged: a card on Cards, and a card's row in the
// side panel (not the pinned ones at the top level: those move in their list).
const SOURCES = "#thread .tile[data-id], #side-cards .side__row[data-card-row]";
const NOT_HERE = ".reader, .index-tree, .editor, #canvas, .lift, .pop, .select-bar, input, textarea, [contenteditable]";
const root = document.documentElement;

const cardId = (el) => el.dataset.id || el.dataset.cardRow;

/** The Index under `el`, as { id, el }, or null: a pinned one in the side panel, or the open Index's page. */
export function indexAt(el) {
	const row = el?.closest?.("#side-pins [data-index-row]");
	if (row) return { id: row.dataset.indexRow, el: row };
	const page = el?.closest?.(".index-detail.page--open");
	const { path } = parseHash();
	return page && path.startsWith("index/") ? { id: path.slice(6), el: page } : null;
}

let lit = null;
/** Lights the Index a card would go into (or none). */
export function lightIndex(target) {
	if (lit === (target?.el || null)) return;
	lit?.classList.remove("index-drop--over");
	lit = target?.el || null;
	lit?.classList.add("index-drop--over");
}

/** Puts the card in the Index, and says so. */
export async function dropInIndex(indexId, noteId) {
	lightIndex(null);
	const index = findIndex(indexId);
	if (!index || !noteId) return;
	if (index.entries.some((e) => e.kind === "note" && e.id === noteId)) return toast(`Already in ${index.name}`);
	await addToIndex(indexId, "note", noteId);
	renderPins();
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 1 } }));
	markDirty({ now: true });
	toast(`Added to ${index.name}`);
}

export function initDropToIndex() {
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
		const target = indexAt(e.target);
		lightIndex(target);
		if (!target) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
	});
	document.addEventListener("drop", (e) => {
		if (!e.dataTransfer?.types.includes(TYPE)) return;
		const target = indexAt(e.target);
		if (!target) return;
		e.preventDefault();
		dropInIndex(target.id, e.dataTransfer.getData(TYPE));
	});
	document.addEventListener("dragend", (e) => {
		root.classList.remove("card-dragging");
		lightIndex(null);
		const src = e.target.closest?.(SOURCES);
		if (src) src.draggable = false;
	});
}
