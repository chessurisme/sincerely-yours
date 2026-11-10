// Card masonry.
//
// Each day's cards fill the columns newest first, each going under whichever
// column is shortest so far, so the bottom of a day stays level instead of
// one column running long. On the thread, a link with a cover picture and a
// wide photo are big: two columns wide, like the articles in a magazine feed
// (views/thread/pack.js works out where everything goes). Positions are set with `translate`, which
// the CSS transitions, so cards glide when the columns change (resize, text
// size, an image loading). Across re-renders, flipCards() animates cards from
// where they were to where they land.
import { state } from "../../models/state.js";
import { thread, threadInner } from "../elements.js";
import { reduceMotion } from "../media-queries.js";
import { sizeBoard } from "./board.js";
import { log, metric } from "../../models/telemetry.js";
import { arcFrom, EASE_OUT } from "../../utils/motion.js";
import { emptySpaces, fillGaps, packTiles } from "./pack.js";
import { drawShelves } from "./gap-shelf.js";

export const CARD_GAP = 12;

/** A photo this much wider than tall is big on the thread. */
const WIDE_PHOTO = 1.25;

/**
 * Whether a tile is two columns wide: a link with a cover picture, or a
 * single photo that is wide. A photo's shape is known once it has loaded;
 * till then it is small, and its loading changes its height, which places
 * the day again (cardResize).
 */
function isBig(tile) {
	const card = tile.querySelector(".card");
	if (!card) return false;
	if (card.classList.contains("card--cover")) return true;
	if (!card.classList.contains("card--image") || card.classList.contains("card--video")) return false;
	const img = card.querySelector(".card__body > .card__image, .card__body > .card__figure > .card__image");
	return !!(img && img.complete && img.naturalHeight && img.naturalWidth / img.naturalHeight >= WIDE_PHOTO);
}

// Cards that look right with more room in them: a note, a checklist, a quote,
// a post, a palette, a canvas, and a link's title panel or cover. The gaps
// the masonry leaves are shared between them (views/thread/pack.js: fillGaps).
const RIGID = ".card--image, .card--gallery, .card--video, .card--showcase, .card--carousel, .card--font, .card--doc, .card--cd, .card--convo, .card--attachments";
const isFlexible = (card) => !!card && !card.matches(RIGID);

// While the thread is still adding its cards a few at a time, nothing grows:
// the gaps change with every card. Once they're all in, the days are laid
// out once more with the gaps filled (views/thread/thread.js).
let fillOn = true;
export function setGapFill(on) {
	fillOn = on;
}

export function columnCount() {
	const w = window.innerWidth;
	return w >= 1024 ? state.columns : w >= 640 ? 2 : 1;
}

// The height each tile had when it was last placed, so a resize report that
// changes nothing (every newly watched tile sends one) costs nothing.
const laidHeight = new WeakMap();

// A masonry that is hidden (the Canvas tab hides the thread with
// display: none) measures 0 wide and every card 0 tall. Placing the cards
// then would pile them all in one spot, and coming back to Cards they would
// all glide out of that pile at once: a stack on screen, and a slow frame
// with many heavy cards. So a hidden masonry is left as it was, and laid out
// once it shows again, only if something changed meanwhile.
let missedLayout = false;

// Where each masonry's columns end, so cards added at the end (the thread
// fills in a few at a time while the browser is idle) are placed under the
// ones already there without measuring every card in the day again. With
// hundreds of cards in one day, measuring them all for every few new ones
// was most of the time spent opening the app.
const placed = new WeakMap();

/**
 * Lays out one masonry: a day's cards, or a box's (views/shelf.js). With
 * `from`, only the cards from that index on are placed, under the earlier
 * ones; if the columns changed since, the whole masonry is laid out instead.
 */
export function layoutDay(box, from = 0) {
	const full = box.clientWidth;
	if (full <= 0) {
		missedLayout = true;
		return;
	}
	const all = Array.from(box.children); // tiles: card + title
	const cols = columnCount();
	const colW = (full - CARD_GAP * (cols - 1)) / cols;
	const last = placed.get(box);
	const extend = from > 0 && last && last.cols === cols && last.colW === colW && last.count === from;
	const cards = extend ? all.slice(from) : all;
	// Big cards only on the thread, and only with room for two columns.
	const mosaic = cols > 1 && threadInner.contains(box);
	const spans = cards.map((c) => (mosaic && isBig(c) ? 2 : 1));
	// Set every width first, then read every height: one reflow, not one per card.
	// --card-w lets the CSS cap text cards at 3:4.
	cards.forEach((c, i) => {
		const w = spans[i] === 2 ? colW * 2 + CARD_GAP : colW;
		c.classList.toggle("tile--big", spans[i] === 2);
		c.style.width = w + "px";
		c.style.setProperty("--card-w", w + "px");
	});
	const inner = cards.map((c) => c.querySelector(".card"));
	// A card grown last time is measured at its own height again.
	inner.forEach((c) => {
		if (c && c.classList.contains("card--grown")) {
			c.style.minHeight = "";
			c.classList.remove("card--grown");
		}
	});
	const heights = cards.map((c) => c.offsetHeight);
	const cardHeights = inner.map((c) => (c ? c.offsetHeight : 0));
	const clipped = inner.map((c) => !!c && c.scrollHeight > c.clientHeight + 2);
	inner.forEach((c, i) => c?.classList.toggle("card--clipped", clipped[i]));
	const items = heights.map((h, i) => ({ h, span: spans[i], flex: isFlexible(inner[i]) }));
	let packed = packTiles(items, cols, CARD_GAP, extend ? last : null);
	// The gaps left are given to the cards that can take them (not while cards are still arriving).
	if (!extend && fillOn && cols > 1) {
		const filled = fillGaps(items, packed, cols, CARD_GAP, colW);
		filled.grow.forEach((g, i) => {
			if (!g || !inner[i]) return;
			inner[i].style.minHeight = cardHeights[i] + g + "px";
			inner[i].classList.add("card--grown");
			heights[i] += g;
		});
		packed = filled;
	}
	cards.forEach((c, i) => laidHeight.set(c, heights[i]));
	const { pos, tops, holes } = packed;
	cards.forEach((c, i) => {
		c.style.translate = `${pos[i].col * (colW + CARD_GAP)}px ${pos[i].y}px`;
	});
	placed.set(box, { cols, colW, tops, holes, count: all.length });
	// The spaces still empty on the thread get a little shelf drawn in them.
	drawShelves(box, mosaic ? emptySpaces(packed, CARD_GAP) : [], colW, CARD_GAP);
	box.style.height = Math.max(0, Math.max(...tops) - CARD_GAP) + "px";
}

export function layoutCards() {
	if (threadInner.clientWidth <= 0) {
		missedLayout = true;
		return;
	}
	const t0 = performance.now();
	const board = threadInner.querySelector(".board");
	if (board) sizeBoard(board);
	const days = threadInner.querySelectorAll(".day__cards");
	days.forEach((day) => layoutDay(day));
	// For the Debug page (models/telemetry.js).
	const n = threadInner.querySelectorAll(".day__cards > .tile").length;
	if (!n) return;
	const ms = performance.now() - t0;
	metric("Grid layout ms", ms);
	log("Grid", `Calculated ${n} box sizes in ${Math.round(ms)}ms`, { level: "routine" });
}

let layoutFrame = 0;
let layoutAll = false;
const dirtyDays = new Set();
function flushLayout() {
	layoutFrame = 0;
	if (layoutAll) layoutCards();
	else {
		const t0 = performance.now();
		let n = 0;
		dirtyDays.forEach((box) => {
			if (!box.isConnected) return;
			layoutDay(box);
			n += box.children.length;
		});
		if (n) {
			const ms = performance.now() - t0;
			metric("Grid layout ms", ms);
			log("Grid", `Calculated ${n} box sizes in ${Math.round(ms)}ms`, { level: "routine" });
		}
	}
	layoutAll = false;
	dirtyDays.clear();
	markOverflow();
}
export function scheduleLayout() {
	layoutAll = true;
	if (!layoutFrame) layoutFrame = requestAnimationFrame(flushLayout);
}

// Card sizes change with the window, the text size and late-loading images.
// Only the day a card sits in is placed again, and only if the card really
// changed height; the whole thread is placed again when its width changes.
let threadWidth = 0;
/** The thread's width as last measured (for the Debug page, without measuring again). */
export const gridWidth = () => Math.round(threadWidth);
export const cardResize = new ResizeObserver((entries) => {
	for (const e of entries) {
		const el = e.target;
		const size = e.borderBoxSize?.[0];
		if (el === threadInner) {
			const w = size ? size.inlineSize : e.contentRect.width;
			// Hidden (0 wide): nothing to place until it shows again.
			if (w < 1) continue;
			if (Math.abs(w - threadWidth) >= 1 || missedLayout) {
				threadWidth = w;
				layoutAll = true;
				missedLayout = false;
			}
			continue;
		}
		const day = el.parentElement;
		if (!day || !day.classList.contains("day__cards")) {
			layoutAll = true; // the cork board, or anything else
			continue;
		}
		const h = size ? size.blockSize : el.offsetHeight;
		// A card in a hidden thread reads 0 tall: not a real change.
		if (h < 1 && !day.clientWidth) continue;
		const was = laidHeight.get(el);
		if (was === undefined || Math.abs(h - was) > 1) dirtyDays.add(day);
	}
	if ((layoutAll || dirtyDays.size) && !layoutFrame) layoutFrame = requestAnimationFrame(flushLayout);
});

export function cardRects() {
	const out = new Map();
	threadInner.querySelectorAll(".day__cards > .tile").forEach((c) => out.set(c.dataset.id, c.getBoundingClientRect()));
	return out;
}

/** Glide cards from their old on-screen place to their new one; fade new ones in. */
export function flipCards(before) {
	if (!before.size || reduceMotion.matches) return;
	const view = thread.getBoundingClientRect();
	threadInner.querySelectorAll(".day__cards > .tile").forEach((c) => {
		const now = c.getBoundingClientRect();
		if (now.bottom < view.top || now.top > view.bottom) return; // off screen
		const was = before.get(c.dataset.id);
		if (!was) {
			// New: it arrives, easing out, a beat after the cards around it make room.
			c.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], { duration: 500, delay: 120, easing: EASE_OUT, fill: "backwards" });
			return;
		}
		// Already here: it travels to its new place on a gentle arc, in and out.
		arcFrom(c, was, { duration: 600 });
	});
}

// The end mark appears only once there is more thread than screen.
export function markOverflow() {
	requestAnimationFrame(() => {
		threadInner.classList.toggle("thread__inner--overflow", thread.scrollHeight > thread.clientHeight + 4);
	});
}
