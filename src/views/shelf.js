// The shelf: the boxes, drawn as file boxes, and the cards inside one.
import { byActivity } from "../models/note.js";
import { boxesMatching, boxNotes, findBox } from "../models/shelf.js";
import { escapeHTML } from "../utils/html.js";
import { cardHTML, fillCard } from "./cards/card.js";
import { $ } from "./dom.js";
import { columnCount, layoutDay } from "./thread/masonry.js";
import { dayGroups } from "./thread/thread.js";

export const shelfPage = $('[data-page="shelf"]');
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
const boxResize = new ResizeObserver(() => {
	cancelAnimationFrame(layoutFrame);
	layoutFrame = requestAnimationFrame(layoutBox);
});

// The cards stand in a box like index cards in a file box: each as wide as
// the box inside, parallel to its front, at its own height, filed close
// together one behind another. A box shows its newest cards, up to four;
// the newest stands at the front. In the drawing's units (a 290 × 284
// stage): the floor's front edge starts at FRONT, and going one whole depth
// back moves by DEPTH.
const FRONT = { x: 20, y: 200 };
const DEPTH = { x: 104, y: -51 };
// How far back each card stands, front first (0 is the front, 1 the back).
const FILED = [0.14, 0.3, 0.46, 0.62];
const CARD_W = 144;
// A card is never more than this much taller than wide (a long note is cut).
const MAX_RATIO = 1.5;
// Cards are drawn at twice the size and shrunk, so they read like home's cards.
const CARD_ZOOM = 2;

/** A real card, as on home, standing in the box (tilted like its front). */
function boxCard(note, { x, floor }) {
	const slot = document.createElement("div");
	slot.className = "box__card";
	// A card is only as tall as it is, standing on the floor: `top` is the
	// floor and the card is lifted by its own height (styles/pages/shelf.css).
	slot.style.cssText = `left:${x}px;top:${floor}px;width:${CARD_W}px;max-height:${CARD_W * MAX_RATIO}px;--card-zoom-w:${(CARD_W - 8) * CARD_ZOOM}px`;
	slot.innerHTML = cardHTML(note);
	const card = slot.firstElementChild;
	card.removeAttribute("tabindex");
	fillCard(card, note);
	return slot;
}

/**
 * A file box, seen from the front left, with the newest of `notes` standing
 * in it. The handle is a hole in the front: the box's dark inside, and the
 * cards in it, show through. The drawing is a 290 × 284 stage, scaled to its width by
 * --box-scale (set by views/shelf.js where it's shown).
 */
export function boxArt(notes) {
	const art = document.createElement("div");
	art.className = "box__art";
	art.setAttribute("aria-hidden", "true");
	art.innerHTML = `<div class="box__stage" inert>
		<svg class="box__layer" viewBox="0 -24 290 284">
			<path d="M15 136L120 84L272 111L170 166Z" fill="#08393c" />
			<path d="M15 136L170 166L168 236L16 200Z" fill="#052a2c" />
		</svg>
		<div class="box__cards"></div>
		<svg class="box__layer" viewBox="0 -24 290 284">
			<path d="M170 166L272 111V185L168 236Z" fill="#0a474b" />
			<path fill-rule="evenodd" fill="#0e5e63" d="M15 136L170 166L168 236L16 200Z
				M78 173.56L106 179C110.42 179.86 114 184.13 114 188.55C114 192.97 110.42 195.86 106 195L78 189.56C73.58 188.7 70 184.42 70 180C70 175.58 73.58 172.7 78 173.56Z" />
		</svg>
	</div>`;
	const shown = notes.slice(0, FILED.length);
	const cards = art.querySelector(".box__cards");
	// The backmost first, so each card in front covers the one behind it.
	// The drawing's y starts at -24; the stage's at 0.
	for (let i = shown.length - 1; i >= 0; i--) {
		const t = FILED[i];
		cards.append(boxCard(shown[i], { x: FRONT.x + DEPTH.x * t, floor: FRONT.y + DEPTH.y * t + 24 }));
	}
	return art;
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

/** The shelf has as many boxes a row as the thread has cards (Display > Columns). */
export function sizeShelf() {
	shelfGrid.style.setProperty("--shelf-cols", columnCount());
	const art = shelfGrid.querySelector(".box__art");
	if (art && art.clientWidth) shelfGrid.style.setProperty("--box-scale", art.clientWidth / 290);
}
// The boxes grow and shrink with their column; their drawings scale along.
const shelfResize = new ResizeObserver(sizeShelf);
shelfResize.observe(shelfGrid);

export function renderShelf() {
	open = { shelf: true, boxId: "" };
	sizeShelf();
	const q = shelfSearch.value;
	shelfSearchWrap.classList.toggle("search--filled", !!q);
	const boxes = boxesMatching(q);
	if (!boxes.length) {
		shelfGrid.innerHTML = `<p class="shelf__empty">${q.trim() ? "No box has that name." : "Your shelf is empty. Make a box to keep cards together."}</p>`;
		return;
	}
	shelfGrid.replaceChildren(
		...boxes.map((b) => {
			const notes = boxNotes(b);
			const btn = document.createElement("button");
			btn.className = "box";
			btn.type = "button";
			btn.dataset.box = b.id;
			btn.setAttribute("aria-label", `${b.name}, ${countLabel(notes.length)}`);
			btn.innerHTML = `<span class="box__name">${nameHTML(b.name)}</span><span class="box__count">${countLabel(notes.length)}</span>`;
			btn.prepend(boxArt(notes));
			return btn;
		}),
	);
	sizeShelf();
}

/** Draws a box's page; false if there is no such box (any more). */
export function renderBox(id) {
	const box = findBox(id);
	if (!box) return false;
	open = { shelf: false, boxId: id };
	const notes = boxNotes(box).sort(byActivity);
	boxTitle.innerHTML = nameHTML(box.name);
	boxCount.textContent = countLabel(notes.length);
	boxResize.disconnect();
	boxCards.replaceChildren();
	if (!notes.length) {
		boxCards.innerHTML = `<div class="box__empty"><p>Nothing in here yet. Hold a card on your notes and choose “Add to Box”.</p></div>`;
		boxCards.firstElementChild.prepend(boxArt([]));
		return true;
	}
	boxCards.append(dayGroups(notes, (tile) => boxResize.observe(tile)));
	boxResize.observe(boxCards);
	return true;
}

export function layoutBox() {
	if (!open.boxId) return;
	boxCards.querySelectorAll(".day__cards").forEach((day) => {
		layoutDay(day);
		// Glide only after the first placement, as on the thread.
		requestAnimationFrame(() => day.classList.add("day__cards--live"));
	});
}

/** The page left the shelf: stop redrawing it. */
export function closeShelf() {
	open = { shelf: false, boxId: "" };
	boxResize.disconnect();
}

/** Redraws whichever shelf page is open, after the notes or boxes change. */
export function refreshShelf() {
	if (open.boxId) renderBox(open.boxId);
	else if (open.shelf) renderShelf();
}

export function openBoxId() {
	return open.boxId;
}
