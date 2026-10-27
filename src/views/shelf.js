// The shelf: the boxes, drawn as file boxes, and the cards inside one.
import { byActivity } from "../models/note.js";
import { boxesMatching, boxNotes, findBox } from "../models/shelf.js";
import { escapeHTML } from "../utils/html.js";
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

// The folders that stick out of a box, back to front. A box shows one per
// card, up to four; the front ones come first.
const FOLDERS = [
	{ x: 176, y: 22, w: 76, h: 140, fill: "#3d63e0", order: 3 },
	{ x: 110, y: -14, w: 100, h: 180, fill: "#ffffff", order: 2 },
	{ x: 52, y: 34, w: 110, h: 140, fill: "#c9b77a", order: 1 },
	{ x: 26, y: 58, w: 110, h: 130, fill: "#f2a8a0", order: 0 },
];

function folder({ x, y, w, h, fill }) {
	const d = `M0 12Q0 8 4 8H6L10 2Q11 0 14 0H${w * 0.36}Q${w * 0.36 + 3} 0 ${w * 0.36 + 4} 2L${w * 0.36 + 8} 8H${w - 4}Q${w} 8 ${w} 12V${h}H0Z`;
	return `<path transform="translate(${x} ${y}) skewY(11)" d="${d}" fill="${fill}" />`;
}

/** A file box, seen from the front left; `count` folders stick out of it. */
export function boxArt(count) {
	const shown = FOLDERS.filter((f) => f.order < Math.min(count, FOLDERS.length));
	return `<svg class="box__art" viewBox="0 -24 290 284" aria-hidden="true" stroke="#0a1312" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
		<path class="box__shadow" d="M24 206L176 242L282 190L282 198L178 252L22 214Z" fill="#0a1312" stroke="none" />
		<path d="M15 100L120 48L272 75L170 130Z" fill="#0b3f42" />
		${shown.map(folder).join("")}
		<path d="M170 130L272 75V185L168 236Z" fill="#2f9483" />
		<path d="M15 100L170 130L168 236L16 200Z" fill="#ffffff" />
		<rect transform="translate(70 148) skewY(11)" width="44" height="16" rx="8" fill="#0a1312" />
	</svg>`;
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
}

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
	shelfGrid.innerHTML = boxes
		.map((b) => {
			const n = boxNotes(b).length;
			return `<button class="box" type="button" data-box="${b.id}" aria-label="${escapeHTML(b.name)}, ${countLabel(n)}">
				${boxArt(n)}
				<span class="box__name">${nameHTML(b.name)}</span>
				<span class="box__count">${countLabel(n)}</span>
			</button>`;
		})
		.join("");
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
		boxCards.innerHTML = `<div class="box__empty">${boxArt(0)}<p>Nothing in here yet. Hold a card on your notes and choose “Add to Box”.</p></div>`;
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
