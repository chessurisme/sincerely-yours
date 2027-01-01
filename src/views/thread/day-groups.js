// Cards grouped by day, for the thread.
import { activityDay } from "../../models/note.js";
import { state } from "../../models/state.js";
import { dayLabel } from "../../utils/dates.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { tileEl } from "../cards/card.js";
import { windowCards } from "./windows.js";
import { layoutDay, columnCount } from "./masonry.js";
export const tiles = new WeakMap();
const cacheOrder = new Set();
export function forgetParkedTiles() {
	for (const note of cacheOrder) if (!tiles.get(note)?.isConnected) { tiles.delete(note); cacheOrder.delete(note); }
}
/** The notes by day (`activityDay`), newest day first; one unlabelled group (key null) with dates hidden. */
export function groupByDay(notes, flat = false) {
	const days = new Map();
	if (!state.showDates || flat) return days.set(null, notes);
	notes.forEach((n) => {
		const key = activityDay(n);
		if (!days.has(key)) days.set(key, []);
		days.get(key).push(n);
	});
	return days;
}

/** A day's block. `continued`: the same day going on under a row of themes, with no heading again. */
export function daySection(key, continued = false) {
	const day = document.createElement("section");
	day.className = "day";
	day.dataset.day = key ?? "";
	if (key === null || continued) {
		day.innerHTML = `<div class="day__cards"></div>`;
	} else {
		day.innerHTML = `<div class="day__head"><span class="day__label"></span><span class="day__line"></span></div><div class="day__cards"></div>`;
		day.querySelector(".day__label").textContent = dayLabel(key);
	}
	return day;
}

/** Same Space: why this card is near the one it started from, under it (views/thread/space.js). Taken off again in any other search. */
function sayWhy(tile, why) {
	tile.querySelector(":scope > .tile__why")?.remove();
	if (!why) return;
	const p = document.createElement("p");
	p.className = "tile__why";
	if (why.surprise) p.dataset.surprise = "";
	p.textContent = why.words;
	tile.append(p);
}

// Newest first; layoutDay() places them round the columns.
export function addTiles(cards, group, onTile, { keep, reuse, why }) {
	group.forEach((n) => {
		const kept = reuse && tiles.get(n);
		const tile = kept || tileEl(n);
		// A kept card says whether its link is still loading now, not when it was made.
		if (kept && articleInFlight.has(n.id)) tile.dataset.fetching = articleInFlight.get(n.id);
		else if (kept) delete tile.dataset.fetching;
		// Same Space's "Started here" ring belongs to one drawing; the thread
		// adds it again below when it should still be there.
		if (kept) tile.classList.remove("tile--space-start");
		sayWhy(tile, why?.get(n));
		if (keep) {
 tiles.set(n, tile); cacheOrder.delete(n); cacheOrder.add(n);
 if (cacheOrder.size > 160) { const oldest = cacheOrder.values().next().value; tiles.delete(oldest); cacheOrder.delete(oldest); }
 }
		cards.appendChild(tile);
		onTile(tile);
	});
}

/**
 * The cards grouped by day, newest day first; inside a day, newest note first.
 * With dates hidden (Display > Show dates), everything is one group with no
 * label. `onTile` sees each tile as it's made. The thread keeps its tiles
 * (`keep`), and reuses them (`reuse`) while searching.
 */
export function dayGroups(notes, onTile, opts = {}) {
 const frag = document.createDocumentFragment(); let shown = 0;
 for (const [key, group] of groupByDay(notes, opts.flat)) {
  for (let from = 0; from < group.length; from += 40) {
   const batch = group.slice(from, from + 40);
   const day = daySection(key, from > 0);
   const cards = day.querySelector(".day__cards");
   const mount = () => { addTiles(cards, batch, onTile, opts); requestAnimationFrame(() => { if (cards.isConnected) layoutDay(cards); }); };
   const release = () => { for (const tile of cards.children) opts.release?.(tile); for (const n of batch) { tiles.delete(n); cacheOrder.delete(n); } };
   if (shown < 24) mount(); else windowCards(day, batch.length, columnCount(), mount, release);
   shown += batch.length; frag.append(day);
  }
 }
 return frag;
}
