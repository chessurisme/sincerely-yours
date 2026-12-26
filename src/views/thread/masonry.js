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
import { computer, reduceMotion } from "../media-queries.js";
import { log, metric } from "../../models/telemetry.js";
import { settleVertically, EASE_OUT } from "../../utils/motion.js";
import { fillGaps, packTiles } from "./pack.js";
import { isParked, scheduleWindow, setSpot, tilesOf, unparkWhere } from "./virtual.js";
import { liveWidth } from "../strip.js";

export const CARD_GAP = 12;

/** A picture at least this wide for its height is big on the thread: a square one, and anything wider. */
const BIG_PHOTO = 0.95;

/**
 * Whether a tile is two columns wide: a single photo, or a link's cover
 * picture, that is square or wide. A tall one stays one column wide (two
 * columns of a tall picture would fill the screen). A picture's shape is
 * known once it has loaded; till then it is small, and its loading changes
 * its height, which places the day again (cardResize).
 */
function isBig(tile) {
	const card = tile.querySelector(".card");
	if (!card) return false;
	if (card.classList.contains("card--carousel")) return true;
	const cover = card.classList.contains("card--cover");
	if (!cover && (!card.classList.contains("card--image") || card.classList.contains("card--video"))) return false;
	const img = card.querySelector(cover ? ".card__article-image" : ".card__body > .card__image, .card__body > .card__figure > .card__image");
	if (!img) return false;
	// A small copy says its shape before it has loaded (services/card-thumbs.js).
	const w = (img.complete && img.naturalWidth) || Number(img.getAttribute("width")) || 0;
	const h = (img.complete && img.naturalHeight) || Number(img.getAttribute("height")) || 0;
	return !!(w && h && w / h >= BIG_PHOTO);
}

// Cards that look right with more room in them: a note, a checklist, a quote,
// a palette, a canvas, and a link's title panel or cover. The gaps
// the masonry leaves are shared between them (views/thread/pack.js: fillGaps).
// A post stays its own height: given a gap it only showed empty room under its author.
const RIGID = ".card--snote, .card--image, .card--gallery, .card--video, .card--showcase, .card--carousel, .card--font, .card--doc, .card--cd, .card--convo, .card--attachments, .card--app";
const isFlexible = (card) => !!card && !card.matches(RIGID);

// While the thread is still adding its cards a few at a time, nothing grows:
// the gaps change with every card. Once they're all in, the days are laid
// out once more with the gaps filled (views/thread/thread.js).
let fillOn = true;
export function setGapFill(on) {
	fillOn = on;
}

const smallTwo = () => state.phoneColumns === 2 && !computer.matches;

export function columnCount(width = liveWidth() - 32) {
	// Keep columns readable when the sidebar or a split pane takes part of the window.
	const fitting = Math.floor((width + CARD_GAP) / (220 + CARD_GAP));
	// A phone has room for one, unless two small ones were asked for (Display > Phone columns).
	if (fitting <= 1 && smallTwo()) return 2;
	return Math.max(1, Math.min(state.columns, fitting));
}

// The height each tile had when it was last placed, so a resize report that
// changes nothing (every newly watched tile sends one) costs nothing.
const laidHeight = new WeakMap();

/** Whether a resize report differs from the card's last placed height. */
export function cardHeightChanged(tile, height) {
	const was = laidHeight.get(tile);
	return was === undefined || Math.abs(height - was) > 1;
}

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

// Each tile's own size as last measured, before any gap was given to it:
// { h, ch, clipped, span }. Once every card is in, the days are placed once
// more to fill their gaps (views/thread/thread.js: drawRest); the cards were
// all measured as they came in, so that pass uses these instead of reading
// every card again. Reading all 325 at once made the browser lay out every
// day, pictures and all, in one go: two seconds on a laptop.
const measured = new WeakMap();

// Placing a masonry is done in four steps, each all reading or all writing,
// so the browser works out the page once however many masonries there are:
//   dayStart  reads the box's width and what's in it
//   dayWrite  sets every tile's width
//   dayRead   reads every tile's height (the one reflow)
//   dayPlace  puts every tile in its place
// The whole thread runs each step over every day before the next step
// (layoutCards). Doing all four a day at a time made the browser lay the
// page out again for every day: seconds, with a thousand cards.

// A day's width, without asking the page for it. Asked right after new cards
// go in, the browser has to lay them all out just to answer, and then again
// once their widths are set: two layouts where one does. Every day in the
// thread (or in a box's page) is as wide as the others, a set amount less than
// the space it sits in, and that space's width comes free from a
// ResizeObserver. The amount is read once, from a real measurement.
const hosts = new WeakMap(); // #thread-inner / #box-cards -> { width, less }
const hostSize = new ResizeObserver((entries) => {
	for (const e of entries) {
		const h = hosts.get(e.target);
		if (h) h.width = e.contentRect.width;
	}
});

function dayWidth(box) {
	const host = box.closest("#thread-inner, #box-cards");
	const h = host && hosts.get(host);
	if (h && h.width > 0 && h.less !== null) return Math.round((h.width - h.less) * 100) / 100;
	const full = box.clientWidth;
	if (host && full > 0) {
		// The layout is fresh now (just read), so these cost nothing more.
		const s = getComputedStyle(host);
		const width = host.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
		if (!h) hostSize.observe(host);
		hosts.set(host, { width, less: width - full });
	}
	return full;
}

/** What's needed to place one masonry, or null when it's hidden. With `reuse`, sizes measured before are used when nothing changed since. */
function dayStart(box, from = 0, reuse = false) {
	if (box.dataset.virtual === "off") return null;
	const full = dayWidth(box);
	if (full <= 0) {
		missedLayout = true;
		return null;
	}
	// Every tile (card + title), with any parked off the page (views/thread/virtual.js).
	const all = tilesOf(box);
	const cols = columnCount(full);
	const colW = (full - CARD_GAP * (cols - 1)) / cols;
	const last = placed.get(box);
	const extend = from > 0 && last && last.cols === cols && last.colW === colW && last.count === from;
	const cards = extend ? all.slice(from) : all;
	// Big cards only on the thread and an Index's Masonry, and only with room for two columns.
	// Two on a phone stay two: a big card there would fill the screen again.
	const mosaic = cols > 1 && !(cols === 2 && smallTwo()) && (threadInner.contains(box) || box.classList.contains("index-masonry"));
	const spans = cards.map((c) => (mosaic && isBig(c) ? 2 : 1));
	// Same columns, same cards, each measured at the width it has now.
	const known = reuse && !extend && last && last.cols === cols && last.colW === colW && last.count === all.length && cards.every((c, i) => measured.get(c)?.span === spans[i]);
	return { box, all, cols, colW, last, extend, cards, spans, known, inner: cards.map((c) => c.querySelector(".card")) };
}

const widthOf = (d, i) => (d.spans[i] === 2 ? d.colW * 2 + CARD_GAP : d.colW);

/**
 * Cards parked off the page (views/thread/virtual.js) come back before they
 * are measured. With `trust`, only the box's other cards changed, so a parked
 * card already measured at the width it gets now stays where it is.
 */
function bringBack(d, trust) {
	if (d.known || d.extend) return;
	const width = new Map(d.cards.map((c, i) => [c, { span: d.spans[i], w: widthOf(d, i) }]));
	unparkWhere(d.box, (c) => {
		if (!trust) return true;
		const m = measured.get(c);
		const now = width.get(c);
		return !m || !now || m.span !== now.span || Math.abs(m.w - now.w) > 0.5;
	});
}

function dayWrite(d) {
	// --card-w lets the CSS cap text cards at 3:4.
	if (!d.known) d.cards.forEach((c, i) => {
		const w = widthOf(d, i);
		c.classList.toggle("tile--big", d.spans[i] === 2);
		c.style.width = w + "px";
		c.style.setProperty("--card-w", w + "px");
	});
	// A card grown last time is measured at its own height again.
	d.inner.forEach((c) => {
		if (c && c.classList.contains("card--grown")) {
			c.style.minHeight = "";
			c.classList.remove("card--grown");
		}
	});
}

function dayRead(d) {
	if (d.known) {
		const m = d.cards.map((c) => measured.get(c));
		d.heights = m.map((x) => x.h);
		d.cardHeights = m.map((x) => x.ch);
		d.clipped = m.map((x) => x.clipped);
		return;
	}
	// A card parked off the page (still there after bringBack) was measured at
	// this width before and hasn't changed since: its sizes are kept.
	const kept = d.cards.map((c) => (isParked(c) ? measured.get(c) : null));
	d.heights = d.cards.map((c, i) => (kept[i] ? kept[i].h : c.offsetHeight));
	d.cardHeights = d.inner.map((c, i) => (kept[i] ? kept[i].ch : c ? c.offsetHeight : 0));
	d.clipped = d.inner.map((c, i) => (kept[i] ? kept[i].clipped : !!c && c.scrollHeight > c.clientHeight + 2));
	d.cards.forEach((c, i) => measured.set(c, { h: d.heights[i], ch: d.cardHeights[i], clipped: d.clipped[i], span: d.spans[i], w: widthOf(d, i) }));
}

function dayPlace(d) {
	const { box, cols, colW, extend, last, cards, inner, heights, cardHeights } = d;
	inner.forEach((c, i) => c?.classList.toggle("card--clipped", d.clipped[i]));
	const items = heights.map((h, i) => ({ h, span: d.spans[i], flex: isFlexible(inner[i]) }));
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
		c.style.left = `${pos[i].col * (colW + CARD_GAP)}px`;
		c.style.translate = `0 ${pos[i].y}px`;
		setSpot(c, pos[i].y, heights[i]);
	});
	placed.set(box, { cols, colW, tops, holes, count: d.all.length });
	box.style.height = Math.max(0, Math.max(...tops) - CARD_GAP) + "px";
}

/** From this many days on, they are measured together (layoutDays). */
const MEASURE_TOGETHER = 6;

/**
 * Places several masonries at once: each step over all of them, one reflow in
 * all. Boxes in `reuse` may use the sizes measured before. `trustParked`: only
 * cards in the page changed, so parked ones keep their sizes (bringBack).
 */
export function layoutDays(boxes, reuse = null, trustParked = false) {
	const days = [];
	for (const box of boxes) {
		const d = dayStart(box, 0, !!reuse && reuse.has(box));
		if (d) days.push(d);
	}
	days.forEach((d) => bringBack(d, trustParked));
	// A day far off screen isn't drawn (content-visibility: styles/home/thread.css),
	// and reading a card's height in one makes the browser lay the page out
	// just for that day: once per day, which was three seconds for a thousand
	// cards. With many days to place they are all drawn for the measuring, so
	// it is one layout for all of them (a tenth of the time).
	// Only the days that read sizes: a day whose sizes are known reads none,
	// and drawing it too only made the browser lay it out for nothing.
	const unknown = days.filter((d) => !d.known);
	const measuring = unknown.length > MEASURE_TOGETHER ? unknown.map((d) => d.box) : [];
	measuring.forEach((box) => box.classList.add("day__cards--measuring"));
	days.forEach(dayWrite);
	days.forEach(dayRead);
	measuring.forEach((box) => box.classList.remove("day__cards--measuring"));
	days.forEach(dayPlace);
	scheduleWindow();
}

/**
 * Lays out one masonry: a day's cards. With
 * `from`, only the cards from that index on are placed, under the earlier
 * ones; if the columns changed since, the whole masonry is laid out instead.
 */
export function layoutDay(box, from = 0) {
	const d = dayStart(box, from);
	if (!d) return;
	bringBack(d, false);
	dayWrite(d);
	dayRead(d);
	dayPlace(d);
	scheduleWindow();
}

/** Lays out the whole thread. `reuseSizes`: cards measured before keep those sizes, except in the days in `changed`. */
export function layoutCards({ reuseSizes = false, changed = null } = {}) {
	if (threadInner.clientWidth <= 0) {
		missedLayout = true;
		return;
	}
	const t0 = performance.now();
	const boxes = threadInner.querySelectorAll(".day__cards");
	layoutDays(boxes, reuseSizes ? new Set([...boxes].filter((b) => !changed || !changed.has(b))) : null, reuseSizes);
	// For the Debug page (models/telemetry.js).
	const n = threadInner.querySelectorAll(".day__cards > .tile").length;
	if (!n) return;
	const ms = performance.now() - t0;
	metric("Grid layout ms", ms);
	log("Grid", `Calculated ${n} box sizes in ${Math.round(ms)}ms`, { level: "routine" });
}

let layoutFrame = 0;
let layoutAll = false;
// Whether the next whole layout must measure every card (true unless only the gap filling asked for it).
let layoutFresh = false;
const dirtyDays = new Set();
function flushLayout() {
	layoutFrame = 0;
	if (layoutAll) layoutCards({ reuseSizes: !layoutFresh, changed: dirtyDays });
	else {
		const t0 = performance.now();
		let n = 0;
		const boxes = [...dirtyDays].filter((box) => box.isConnected);
		// Only cards in the page report a change of size: the parked ones keep theirs.
		layoutDays(boxes, null, true);
		for (const box of boxes) n += box.children.length;
		if (n) {
			const ms = performance.now() - t0;
			metric("Grid layout ms", ms);
			log("Grid", `Calculated ${n} box sizes in ${Math.round(ms)}ms`, { level: "routine" });
		}
	}
	layoutAll = false;
	layoutFresh = false;
	dirtyDays.clear();
	markOverflow();
}
/** Lays the whole thread out on the next frame. `measured`: no card changed size, only the gaps are to be filled again. */
export function scheduleLayout({ measured = false } = {}) {
	layoutAll = true;
	if (!measured) layoutFresh = true;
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
				layoutFresh = true;
				missedLayout = false;
			}
			continue;
		}
		const day = el.parentElement;
		if (!day || !day.classList.contains("day__cards")) {
			layoutAll = true; // anything else that changed size
			layoutFresh = true;
			continue;
		}
		const h = size ? size.blockSize : el.offsetHeight;
		// A card in a hidden thread reads 0 tall: not a real change.
		if (h < 1 && !day.clientWidth) continue;
		if (cardHeightChanged(el, h)) dirtyDays.add(day);
	}
	if ((layoutAll || dirtyDays.size) && !layoutFrame) layoutFrame = requestAnimationFrame(flushLayout);
});

/**
 * A link's cover says its shape only once it has loaded, and its shape
 * decides how wide its card is (isBig): its day is placed again then, even
 * if the card's height happened not to change.
 */
export function watchCover(tile) {
	const img = tile.querySelector(".card--cover .card__article-image");
	if (!img || img.complete) return;
	img.addEventListener(
		"load",
		() => {
			const day = tile.parentElement;
			if (!day || !day.classList.contains("day__cards")) return;
			dirtyDays.add(day);
			if (!layoutFrame) layoutFrame = requestAnimationFrame(flushLayout);
		},
		{ once: true },
	);
}

export function cardRects() {
	const out = new Map();
	threadInner.querySelectorAll(".day__cards > .tile").forEach((c) => out.set(c.dataset.id, c.getBoundingClientRect()));
	return out;
}

/** Settle existing cards vertically and fade new ones in. */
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
		settleVertically(c, was, { duration: 600 });
	});
}

// The end mark appears only once there is more thread than screen.
export function markOverflow() {
	requestAnimationFrame(() => {
		threadInner.classList.toggle("thread__inner--overflow", thread.scrollHeight > thread.clientHeight + 4);
	});
}
