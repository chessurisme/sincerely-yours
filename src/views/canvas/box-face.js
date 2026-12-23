// A box on a canvas made before boxes became Indexes: its cards stacked like a
// small deck, its name and how many. New ones can't be put on a canvas any
// more; this only keeps old boards looking as they did (views/canvas/real.js).
import "../../styles/cards/box-face.css";
import { baseName } from "../../models/attachments.js";
import { PRIVATE_TAGS, withoutPrivate } from "../../models/private-cards.js";
import { boxNotes } from "../../models/shelf.js";
import { escapeHTML } from "../../utils/html.js";
import { fileIconEl, fileInfo } from "../attachments.js";
import { cardHTML, fillCard } from "../cards/card.js";

// A box is its cards, stacked like a small deck: the newest on
// top, up to three more peeking out behind it, each turned a little. In the
// drawing's units (a 290 × 284 stage, scaled by --box-scale).
const CARD_W = 168;
// Every card in the stack has one shape, like a deck: a short note leaves
// room under it, a long one is cut (and fades out).
const CARD_RATIO = 1.25;
// Cards are drawn a bit larger and shrunk, so they read like home's cards,
// with text big enough to make out (styles/cards/box-face.css: zoom 1 / CARD_ZOOM).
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
 * --box-scale (boxFaceEl).
 */
function boxArt(notes) {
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
 * The box's face: its stacked cards, name and how many. `artWidth` is how wide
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

/**
 * A box's cards as shown: private ones left out
 * (models/private-cards.js), unless the box is the one that gathers them
 * (its tag is private, nsfw or hidden).
 */
function shownIn(box) {
	const notes = boxNotes(box);
	return PRIVATE_TAGS.includes(box.tag) ? notes : withoutPrivate(notes);
}
