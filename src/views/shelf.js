// The shelf: the boxes, each drawn as a stack of its cards, and the cards in one.
import { clearCardWindows } from "./thread/windows.js";
import { fileIconEl, fileInfo, releaseAttachments } from "./attachments.js";
import { baseName } from "../models/attachments.js";
import { byActivity } from "../models/note.js";
import { boxesMatching, boxNotes, findBox } from "../models/shelf.js";
import { PRIVATE_TAGS, withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { escapeHTML } from "../utils/html.js";
import { cardHTML, fillCard } from "./cards/card.js";
import { $ } from "./dom.js";
import { renderPins } from "./pins.js";
import { isPlayable } from "./reader/music.js";
import { cardHeightChanged, columnCount, layoutDays } from "./thread/masonry.js";
import { dayGroups } from "./thread/day-groups.js";

export const shelfSearch = $("#shelf-search");
const shelfSearchWrap = $("#shelf-search-wrap");
export const shelfGrid = $("#shelf-grid");
export const boxPage = $('[data-page="shelf/box"]');
export const boxCards = $("#box-cards");
const boxTitle = $("#box-title");
const boxCount = $("#box-count");

// What's open, so a change elsewhere (a sync, a delete) can redraw it.
let open = { shelf: false, boxId: "" };

// A box's cards are laid out as on the thread, one masonry per day; they
// re-lay as the page or a card changes size (the window, a picture loading).
let layoutFrame = 0;
let boxWidth = 0;
let layoutAll = true;
const dirtyDays = new Set();
const boxResize = new ResizeObserver((entries) => {
	for (const e of entries) {
		if (e.target === boxCards) {
			const w = e.contentRect.width;
			if (w > 0 && Math.abs(w - boxWidth) > 1) {
				boxWidth = w;
				layoutAll = true;
			}
		} else {
			const h = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height;
			const day = e.target.parentElement;
			if (h > 0 && day?.classList.contains("day__cards") && cardHeightChanged(e.target, h)) dirtyDays.add(day);
		}
	}
	if ((layoutAll || dirtyDays.size) && !layoutFrame) layoutFrame = requestAnimationFrame(layoutBox);
});

// A box on the shelf is its cards, stacked like a small deck: the newest on
// top, up to three more peeking out behind it, each turned a little. In the
// drawing's units (a 290 × 284 stage, scaled by --box-scale).
const CARD_W = 168;
// Every card in the stack has one shape, like a deck: a short note leaves
// room under it, a long one is cut (and fades out).
const CARD_RATIO = 1.25;
// Cards are drawn a bit larger and shrunk, so they read like home's cards,
// with text big enough to make out (styles/pages/shelf.css: zoom 1 / CARD_ZOOM).
const CARD_ZOOM = 1.4;
// How each card in the stack sits, top first: turned (deg) and moved (px).
const STACK = [
	{ r: 0, x: 0, y: 0 },
	{ r: -5, x: -14, y: 6 },
	{ r: 6, x: 14, y: 8 },
	{ r: -9, x: -6, y: 14 },
];

/** A real card, as on home, in the stack. */
function stackCard(note, { r, x, y }) {
	const slot = document.createElement("div");
	slot.className = "box__card";
	slot.style.cssText = `width:${CARD_W}px;height:${CARD_W * CARD_RATIO}px;--card-zoom-w:${CARD_W * CARD_ZOOM}px;--card-zoom-h:${CARD_W * CARD_RATIO * CARD_ZOOM}px;--r:${r}deg;--x:${x}px;--y:${y}px`;
	slot.innerHTML = cardHTML(note);
	const card = slot.firstElementChild;
	card.removeAttribute("tabindex");
	fillCard(card, note);
	// A card of only files the app can't show (a ZIP, a document): its first
	// file's big icon, name and size, not a thin bar on an empty card.
	const files = note.attachments || [];
	if (card.classList.contains("card--attachments") && files.length && files.every((a) => a.kind === "file")) {
		slot.classList.add("box__card--file");
		slot.replaceChildren(fileFace(files));
		return slot;
	}
	if (card.querySelector(".cd")) {
		slot.classList.add("box__card--cd");
		slot.style.height = `${CARD_W}px`;
		slot.style.setProperty("--card-zoom-h", `${CARD_W * CARD_ZOOM}px`);
	}
	return slot;
}

function fileFace(files) {
	const face = document.createElement("div");
	face.className = "box__file";
	const name = document.createElement("span");
	name.className = "box__file-name";
	name.textContent = baseName(files[0].name);
	const info = document.createElement("span");
	info.className = "box__file-info";
	info.textContent = files.length > 1 ? `${fileInfo(files[0])} · ${files.length - 1} more` : fileInfo(files[0]);
	face.append(fileIconEl(files[0], "att__icon box__file-icon"), name, info);
	return face;
}

/**
 * The newest of `notes`, stacked like cards on a table; with none, an empty
 * dashed card. The drawing is a 290 × 284 stage, scaled to its width by
 * --box-scale (set by views/shelf.js where it's shown).
 */
export function boxArt(notes) {
	const art = document.createElement("div");
	art.className = "box__art";
	art.setAttribute("aria-hidden", "true");
	art.innerHTML = `<div class="box__stage" inert><div class="box__cards"></div></div>`;
	const cards = art.querySelector(".box__cards");
	const shown = notes.slice(0, STACK.length);
	if (!shown.length) {
		const empty = document.createElement("div");
		empty.className = "box__card box__card--empty";
		empty.style.cssText = `width:${CARD_W}px;height:${CARD_W * CARD_RATIO}px`;
		cards.append(empty);
		return art;
	}
	// The bottom card first, so each one above covers it.
	for (let i = shown.length - 1; i >= 0; i--) cards.append(stackCard(shown[i], STACK[i]));
	return art;
}

/**
 * A box as the Shelf draws it (its stacked cards, name and how many), but not
 * a button: for showing elsewhere, like on a canvas. `artWidth` is how wide
 * its drawing is, in px, so the stack scales to it.
 */
export function boxFaceEl(b, artWidth) {
	const notes = shownIn(b);
	const el = document.createElement("div");
	el.className = "box box--face";
	el.style.setProperty("--box-scale", String(artWidth / 290));
	el.innerHTML = `<span class="box__name">${nameHTML(b.name)}</span><span class="box__count">${countLabel(notes.length)}</span>`;
	el.prepend(boxArt(notes));
	return el;
}

/** A box's name, its last word in italics, the way "Archived files" is set. */
function nameHTML(name) {
	const words = name.split(" ");
	if (words.length < 2) return escapeHTML(name);
	const last = words.pop();
	return `${escapeHTML(words.join(" "))} <em>${escapeHTML(last)}</em>`;
}

function countLabel(n) {
	return `${n} card${n === 1 ? "" : "s"}`;
}

/** Size the Shelf from the room its boxes actually have. */
export function sizeShelf() {
	setColumns();
	const art = shelfGrid.querySelector(".box__art");
	if (art && art.clientWidth) shelfGrid.style.setProperty("--box-scale", art.clientWidth / 290);
}

/**
 * Sets the columns without reading any size. Reading one right after the boxes
 * change makes the browser lay out the whole page then and there (a page of
 * thousands of elements: half a second on a phone), so the drawings' scale is
 * measured on the next frame instead, and only when the columns changed or it
 * was never set. A change of width is the ResizeObserver's.
 */
function setColumns() {
	const cols = String(columnCount(shelfWidth || undefined));
	if (shelfGrid.style.getPropertyValue("--shelf-cols") === cols && shelfGrid.style.getPropertyValue("--box-scale")) return;
	shelfGrid.style.setProperty("--shelf-cols", cols);
	cancelAnimationFrame(shelfFrame);
	shelfFrame = requestAnimationFrame(sizeShelf);
}
// The boxes grow and shrink with their column; their drawings scale along.
// Only a change of width counts (sizing the drawings changes the height),
// and the work waits for the next frame, so this never loops.
let shelfWidth = 0;
let shelfFrame = 0;
const shelfResize = new ResizeObserver(([e]) => {
	const w = e.contentRect.width;
	if (Math.abs(w - shelfWidth) < 1) return;
	shelfWidth = w;
	cancelAnimationFrame(shelfFrame);
	shelfFrame = requestAnimationFrame(sizeShelf);
});
shelfResize.observe(shelfGrid);

export function renderShelf() {
	open = { shelf: true, boxId: "" };
	for (const item of document.querySelectorAll("#shelf-sort-menu [data-sort]")) item.setAttribute("aria-checked", String(item.dataset.sort === state.shelfSort));
	setColumns();
	// "Play all": every song and recording saved, when there are any.
	const playable = state.notes.some(isPlayable);
	if ($("#shelf-play-all").hidden === playable) $("#shelf-play-all").hidden = !playable;
	const q = shelfSearch.value;
	shelfSearchWrap.classList.toggle("search--filled", !!q);
	const boxes = boxesMatching(q);
	if (!boxes.length) {
		shelfGrid.innerHTML = `<p class="shelf__empty">${q.trim() ? "No box has that name, or a card like that." : "Your shelf is empty. Make a box to keep cards together."}</p>`;
		return;
	}
	// Each box draws up to four real cards. Built afresh on every key typed in
	// the search and every visit, that was most of a slow shelf: a box that
	// hasn't changed is kept as it is, and one whose cards haven't is given its
	// old drawing. Only boxes on the page now are reused, so their pictures
	// are never ones controllers/resources.js has let go of.
	const was = new Map([...shelfGrid.querySelectorAll(":scope > .box")].map((el) => [el.dataset.box, el]));
	const next = boxes.map(({ box: b, found }) => {
		const notes = shownIn(b);
		const art = notes.slice(0, STACK.length).map((n) => `${n.id}@${n.updatedAt}`).join("|");
		// Found by the cards in it: how many of them match.
		const count = found ? `${found} of ${countLabel(notes.length)} match` : countLabel(notes.length);
		const sig = `${b.name}|${b.pinnedAt || ""}|${count}|${art}`;
		const old = was.get(b.id);
		if (old && old.dataset.sig === sig) return old;
		const btn = document.createElement("button");
		btn.className = "box";
		btn.type = "button";
		btn.dataset.box = b.id;
		btn.dataset.sig = sig;
		btn.dataset.art = art;
		btn.setAttribute("aria-label", `${b.name}${b.pinnedAt ? ", pinned" : ""}, ${count}`);
		const pin = b.pinnedAt ? `<svg class="icon icon--16 box__pin" aria-hidden="true"><use href="#i-pin" /></svg>` : "";
		btn.innerHTML = `<span class="box__name">${pin}${nameHTML(b.name)}</span><span class="box__count">${count}</span>`;
		const keep = old && old.dataset.art === art && old.querySelector(":scope > .box__art");
		btn.prepend(keep || boxArt(notes));
		return btn;
	});
	// The same boxes in the same order: nothing to put on the page.
	const now = [...shelfGrid.children];
	if (now.length !== next.length || next.some((el, i) => el !== now[i])) shelfGrid.replaceChildren(...next);
}

/**
 * A box's cards as the Shelf shows them: private ones left out
 * (models/private-cards.js), unless the box is the one that gathers them
 * (its tag is private, nsfw or hidden).
 */
export function shownIn(box) {
	const notes = boxNotes(box);
	return PRIVATE_TAGS.includes(box.tag) ? notes : withoutPrivate(notes);
}

/** Draws a box's page; false if there is no such box (any more). */
export function renderBox(id) {
	const box = findBox(id);
	if (!box) return false;
	open = { shelf: false, boxId: id };
	const notes = shownIn(box).sort(byActivity);
	boxTitle.innerHTML = nameHTML(box.name);
	// A smart box says which tag fills it.
	boxCount.textContent = box.tag ? `${countLabel(notes.length)} · fills itself with #${box.tag}` : countLabel(notes.length);
	const pin = $("#box-pin");
	pin.setAttribute("aria-pressed", String(!!box.pinnedAt));
	pin.setAttribute("aria-label", box.pinnedAt ? "Unpin from the front of the shelf" : "Pin to the front of the shelf");
	// The box's own music, one after another (controllers/music-player.js).
	$("#box-play").hidden = !notes.some(isPlayable);
	boxResize.disconnect();
	cancelAnimationFrame(layoutFrame);
	layoutFrame = 0;
	layoutAll = true;
	dirtyDays.clear();
	clearCardWindows(boxCards);
	boxCards.replaceChildren();
	if (!notes.length) {
		boxCards.innerHTML = `<div class="box__empty"><p>Nothing in here yet. Drag a card here, or hold one on your notes and choose “Add to Box”.</p></div>`;
		boxCards.firstElementChild.prepend(boxArt([]));
		return true;
	}
	boxCards.append(dayGroups(notes, (tile) => boxResize.observe(tile), { release: (tile) => { boxResize.unobserve(tile); releaseAttachments(tile); } }));
	boxResize.observe(boxCards);
	return true;
}

export function layoutBox() {
	layoutFrame = 0;
	if (!open.boxId) return;
	// A picture loading changes its own day, not every card in the box.
	const days = layoutAll ? [...boxCards.querySelectorAll(".day__cards")] : [...dirtyDays].filter((d) => d.isConnected);
	layoutDays(days);
	layoutAll = false;
	dirtyDays.clear();
	days.forEach((day) => {
		// Glide only after the first placement, as on the thread.
		requestAnimationFrame(() => day.classList.add("day__cards--live"));
	});
}

/** The page left the shelf: stop redrawing it. */
export function closeShelf() {
	open = { shelf: false, boxId: "" };
	boxResize.disconnect();
	cancelAnimationFrame(layoutFrame);
	layoutFrame = 0;
	dirtyDays.clear();
}

/** Redraws whichever shelf page is open, after the notes or boxes change. */
export function refreshShelf() {
	// A pinned box's name and cards are in the side panel too.
	renderPins();
	if (open.boxId) renderBox(open.boxId);
	else if (open.shelf) renderShelf();
}

export function openBoxId() {
	return open.boxId;
}
