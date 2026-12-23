// Cards and boxes on a canvas, in their own design: a card as on Cards (its
// face and title), a box from before Indexes as its stack of cards, name and
// count. Drawn as HTML inside the SVG (a foreignObject), at a fixed width and
// scaled to the element, so they look the same at any size. Built once per
// card or box and reused while it hasn't changed, so the board stays quick.
// A picture saved from the canvas uses the plain drawing (render.js) instead:
// a picture file can't carry the app's styles.
import { boxFaceEl } from "./box-face.js";
import { tileEl } from "../cards/card.js";

/** The width a card or box is laid out at, before it's scaled to its element. */
export const REAL_W = 240;

const cache = new Map(); // "card:<id>" | "box:<id>" -> { key, el }
const building = new Set();

function cardKey(n) {
	return `${n.updatedAt || ""}|${n.title || ""}|${document.documentElement.dataset.theme || ""}`;
}
function boxKey(b) {
	return `${b.updatedAt || ""}|${b.name}|${b.cards.join(",")}|${document.documentElement.dataset.theme || ""}`;
}

/** A card's or box's face, built or reused; null when it's gone. */
function face(kind, id, { notes, boxes }) {
	const item = kind === "card" ? notes && notes.get(id) : boxes && boxes.get(id);
	if (!item) return null;
	const key = kind === "card" ? cardKey(item) : boxKey(item);
	const hit = cache.get(`${kind}:${id}`);
	if (hit && hit.key === key) return hit.el;
	const identity = `${kind}:${id}`;
	if (building.has(identity)) return null;
	building.add(identity);
	let el;
	try {
		el = kind === "card" ? tileEl(item) : boxFaceEl(item, REAL_W - 12);
	} finally {
		building.delete(identity);
	}
	el.classList.add("cv-real__face");
	el.removeAttribute("tabindex");
	el.querySelectorAll("[tabindex], a, button, input").forEach((x) => x.setAttribute("tabindex", "-1"));
	el.setAttribute("inert", "");
	el.dataset.realKey = `${kind}:${id}:${key}`; // copies carry it too, so a holder knows its copy is current
	cache.set(`${kind}:${id}`, { key, el });
	if (cache.size > 400) cache.delete(cache.keys().next().value);
	return el;
}

/**
 * The markup that holds a real face, in an element's own box: filled in by
 * fillReal once it's on the page. Null when it can't be shown (gone).
 */
export function realHolder(el, kind, id, ctx) {
	if (el.appearance === "compact" || building.has(`${kind}:${id}`)) return null;
	const item = kind === "card" ? ctx.notes && ctx.notes.get(id) : ctx.boxes && ctx.boxes.get(id);
	if (!item) return null;
	const k = el.w / REAL_W;
	return `<rect width="${el.w}" height="${el.h}" fill="transparent"/><foreignObject width="${el.w}" height="${el.h}" class="cv-real"><div xmlns="http://www.w3.org/1999/xhtml" class="cv-real__holder" data-real="${kind}" data-ref="${id}" style="width:${REAL_W}px;height:${el.h / k}px;transform:scale(${k})"></div></foreignObject>`;
}

/**
 * Puts the faces into every holder under `root`. A face is one element, and
 * an element can only be in one place: the same card on the Canvas board and
 * in a canvas card's preview (on Cards or in the reader) would take it from
 * one another, leaving the other a blank box. So a face already shown
 * somewhere else is copied (they're pictures, with nothing to tap).
 */
export function fillReal(root, ctx) {
	for (const h of root.querySelectorAll("[data-real]")) {
		const el = face(h.dataset.real, h.dataset.ref, ctx);
		if (!el || el.parentNode === h) continue;
		// Only the holder's own copy is kept as it is; a cached face that sits in another holder is cloned.
		const shown = h.firstElementChild;
		if (shown && shown.dataset.realKey === el.dataset.realKey) continue;
		h.replaceChildren(el.parentNode ? el.cloneNode(true) : el);
	}
}

/**
 * How tall a card or box stands at a width, in px: measured once, off
 * screen, inside `host` so the app's styles apply.
 */
export function realHeight(kind, id, ctx, host, width) {
	const cached = face(kind, id, ctx);
	if (!cached) return 0;
	// Measured on a copy when the face is on show: moving it here would take it off the board.
	const el = cached.parentNode ? cached.cloneNode(true) : cached;
	const probe = document.createElement("div");
	probe.className = "cv-real__probe";
	probe.style.width = `${REAL_W}px`;
	probe.append(el);
	host.append(probe);
	const h = probe.offsetHeight;
	probe.remove();
	return Math.ceil(h * (width / REAL_W));
}
