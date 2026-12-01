// Virtual scrolling for the home thread.
//
// Every card is placed by the masonry with `translate` inside a day box of a
// set height, so a card can leave the page without anything else moving.
// Cards far from the screen are taken out ("parked") and put back as they
// come near again. With a thousand cards the page then holds only the few
// dozen around the screen: scrolling, a resize report or a style change has
// far fewer elements to work through, and far-off pictures are let go.
//
// Each day box keeps its full list of tiles here, in order, so the masonry
// and the thread still see every card (`tilesOf`). A layout that must measure
// cards again puts the box's parked cards back first (`unparkAll`); one that
// reuses sizes, or only adds cards at the end, never needs them in the page.
import { app, thread, threadInner } from "../elements.js";

// Day box → every tile in it, in order, parked or not.
const lists = new WeakMap();
// Tile → where the masonry last put it in its box: { y, h }.
const spots = new WeakMap();
// Tiles out of the page just now.
const parked = new WeakSet();

// Hooks the thread and masonry give: watching a tile's size, and bringing a
// returning tile up to date (its selection, sync edge and loading word may
// have changed while it was away).
let hooks = { watch() {}, unwatch() {}, returned() {}, shown() {} };
export function setVirtualHooks(more) {
	hooks = { ...hooks, ...more };
}

/** Every tile in a masonry, in order, including those parked. Boxes the thread doesn't track (the shelf's) are their children. */
export function tilesOf(box) {
	return lists.get(box) || Array.from(box.children);
}

/** Takes in tiles just added at the end of a thread day box, so they're tracked with the rest. */
export function trackBox(box) {
	let list = lists.get(box);
	if (!list) lists.set(box, (list = []));
	const known = new Set(list);
	for (const t of box.children) {
		if (known.has(t)) continue;
		// A card kept from an earlier drawing (a search reuses them) may have
		// been parked then: it is in the page again now.
		parked.delete(t);
		list.push(t);
	}
}

/** Where the masonry put a tile, kept so the window never has to measure it. */
export function setSpot(tile, y, h) {
	spots.set(tile, { y, h });
}

export const isParked = (tile) => parked.has(tile);

/** The thread's tile for a note id, in the page or parked. */
export function findTile(id) {
	for (const box of threadInner.querySelectorAll(".day__cards")) {
		const hit = tilesOf(box).find((t) => t.dataset.id === id);
		if (hit) return hit;
	}
	return null;
}

/** Every tile on the thread, in order, parked or not. */
export function allTiles() {
	return [...threadInner.querySelectorAll(".day__cards")].flatMap((box) => tilesOf(box));
}

/** Puts a tile back in its box, just before the next tile of the list that is in the page, so the page keeps reading order. */
function unpark(box, list, i) {
	const tile = list[i];
	let next = null;
	for (let k = i + 1; k < list.length; k++) {
		if (!parked.has(list[k]) && list[k].parentNode === box) {
			next = list[k];
			break;
		}
	}
	parked.delete(tile);
	box.insertBefore(tile, next);
	hooks.watch(tile);
	hooks.returned(tile);
}

function park(tile) {
	hooks.unwatch(tile);
	parked.add(tile);
	tile.remove();
}

/** Puts the parked tiles of a box that `pred` picks back in the page, before its cards are measured again. */
export function unparkWhere(box, pred) {
	const list = lists.get(box);
	if (!list) return;
	let back = false;
	list.forEach((t, i) => {
		if (parked.has(t) && pred(t)) {
			unpark(box, list, i);
			back = true;
		}
	});
	if (back) {
		scheduleWindow();
		hooks.shown();
	}
}

// How far beyond the screen cards stay in the page: a screen and a half each
// way, so a quick flick finds them there already, pictures and all.
const REACH = 1.5;

let frame = 0;
/** Works out which cards should be in the page, on the next frame. */
export function scheduleWindow() {
	if (!frame) frame = requestAnimationFrame(windowTiles);
}

function windowTiles() {
	frame = 0;
	const viewH = thread.clientHeight;
	// Hidden (the Canvas tab): nothing to judge by. It runs again on showing.
	if (!viewH) return;
	// Behind the Shelf or Canvas the cards aren't drawn, and measuring them
	// would make the browser work them out for nothing. Nothing moves there.
	if (app.classList.contains("app--shelf") || app.classList.contains("app--canvas")) return;
	const reach = Math.max(800, viewH * REACH);
	const top = thread.getBoundingClientRect().top;
	const focused = document.activeElement;
	let returned = false;
	// Every day measured first, then cards parked or brought back: a day read
	// after the one before it changed made the browser lay the page out again, day by day.
	const days = [];
	for (const box of threadInner.querySelectorAll(".day__cards")) {
		const list = lists.get(box);
		if (list) days.push({ box, list, boxTop: box.getBoundingClientRect().top - top, height: box.offsetHeight });
	}
	for (const { box, list, boxTop, height } of days) {
		// A whole day far away: every card in it goes, with no card looked at.
		const far = boxTop > viewH + reach || boxTop + height < -reach;
		list.forEach((tile, i) => {
			const spot = spots.get(tile);
			// Not placed yet: it stays till the masonry has measured it.
			if (!spot) return;
			const y = boxTop + spot.y;
			const near = !far && y < viewH + reach && y + spot.h > -reach;
			if (near && parked.has(tile)) {
				unpark(box, list, i);
				returned = true;
			} else if (!near && !parked.has(tile) && tile.parentNode === box && !tile.contains(focused)) park(tile);
		});
	}
	if (returned) hooks.shown();
}

// Scrolling brings cards in and takes them out, at most once a frame.
let wired = false;
export function initVirtual() {
	if (wired) return;
	wired = true;
	thread.addEventListener("scroll", scheduleWindow, { passive: true });
	window.addEventListener("resize", scheduleWindow, { passive: true });
}
