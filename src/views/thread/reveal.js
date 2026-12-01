// Cards on the thread fade in and rise a little as they scroll into view,
// once each, a few at a time one just after another.
//
// Until then a card is see-through (styles/home/thread.css hides a tile
// with no data-shown). With less motion asked for, cards just show.
import { reduceMotion } from "../media-queries.js";
import { threadInner } from "../elements.js";
import { allTiles } from "./virtual.js";

const RISE = [
	{ opacity: 0, transform: "translateY(24px) scale(0.98)" },
	{ opacity: 1, transform: "none" },
];
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const STAGGER = 50; // ms between cards arriving together
const MAX_DELAY = 300;

// A search's cards arrive more slowly than the thread's: the eye is waiting
// for them, and a slower rise reads as the answer coming (views/thread/thread.js).
let slow = false;
export function setSlowReveal(on) {
	slow = on;
}

function show(tile, delay) {
	tile.dataset.shown = "1";
	// Already moving (a new card arriving, views/thread/masonry.js): leave it be.
	if (reduceMotion.matches || tile.getAnimations().length) return;
	tile.animate(RISE, { duration: slow ? 1000 : 600, delay: slow ? delay * 1.8 : delay, easing: EASE, fill: "backwards" });
}

const seen =
	typeof IntersectionObserver === "function"
		? new IntersectionObserver(
				(entries) => {
					// Top to bottom, left to right, so they arrive in reading order.
					const coming = entries.filter((e) => e.isIntersecting);
					coming.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
					let k = 0;
					for (const e of coming) {
						seen.unobserve(e.target);
						show(e.target, Math.min(k++ * STAGGER, MAX_DELAY));
					}
				},
				{ rootMargin: "0px 0px -32px 0px" },
			)
		: null;

/**
 * Every card on the thread is hidden again and comes in anew as it scrolls
 * into view: when the doorway is come back to (the rise plays again on the
 * next scroll down), and when a search starts (its cards arrive afresh).
 */
export function resetReveal(root) {
	if (!seen || reduceMotion.matches) return;
	// The thread's cards parked off the page too (views/thread/virtual.js).
	const tiles = root === threadInner ? allTiles() : root.querySelectorAll(".day__cards > .tile");
	tiles.forEach((tile) => {
		if (!tile.dataset.shown) return;
		delete tile.dataset.shown;
		seen.observe(tile);
	});
}

/** Watches a tile, to bring it in when it first scrolls into view. */
export function revealOnScroll(tile) {
	if (tile.dataset.shown) return;
	if (!seen) tile.dataset.shown = "1";
	else seen.observe(tile);
}

export function forgetReveal(tile) { seen?.unobserve(tile); }
