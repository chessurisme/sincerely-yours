// Cards on the thread fade in and rise a little as they scroll into view,
// once each, a few at a time one just after another.
//
// Until then a card is see-through (styles/home/thread.css hides a tile
// with no data-shown). With less motion asked for, cards just show.
import { reduceMotion } from "../media-queries.js";

const RISE = [
	{ opacity: 0, transform: "translateY(24px) scale(0.98)" },
	{ opacity: 1, transform: "none" },
];
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const STAGGER = 50; // ms between cards arriving together
const MAX_DELAY = 300;

function show(tile, delay) {
	tile.dataset.shown = "1";
	// Already moving (a new card arriving, views/thread/masonry.js): leave it be.
	if (reduceMotion.matches || tile.getAnimations().length) return;
	tile.animate(RISE, { duration: 600, delay, easing: EASE, fill: "backwards" });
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

/** Watches a tile, to bring it in when it first scrolls into view. */
export function revealOnScroll(tile) {
	if (tile.dataset.shown) return;
	if (!seen) tile.dataset.shown = "1";
	else seen.observe(tile);
}
