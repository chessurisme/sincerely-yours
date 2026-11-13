// The home thread: every note's card, grouped by day.
import * as att from "../../models/attachments.js";
import { activityDay, byActivity } from "../../models/note.js";
import { lastSearchWasClose, parseQuery, searchNotes } from "../../models/search.js";
import { markSearchWords } from "./search-marks.js";
import { state } from "../../models/state.js";
import { dayLabel } from "../../utils/dates.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { tileEl } from "../cards/card.js";
import { thread, threadInner } from "../elements.js";
import { paintPicturesWaiting, paintSyncMarks } from "../offline.js";
import { reader } from "../reader/elements.js";
import { refreshShelf } from "../shelf.js";
import { boardEl } from "./board.js";
import { onThisDay, shortName } from "../../models/on-this-day.js";
import { resetReveal, revealOnScroll, setSlowReveal } from "./reveal.js";
import { atDoor, doorHeight, doorMore, syncDoor } from "../door.js";
import { themeBarEl, themesEl } from "./themes.js";
import { cardRects, cardResize, columnCount, flipCards, layoutCards, layoutDay, markOverflow, scheduleLayout, setGapFill, watchCover } from "./masonry.js";
import { THEMES_EVERY } from "../../models/door.js";
import { arriveTile } from "./arrivals.js";
import { lostStarEl } from "./lost-star.js";
import { spaceBarEl, spaceEmptyText, spaceResults, spaceView } from "./space.js";
import { searchSpace } from "./search.js";
import { alert, log, metric } from "../../models/telemetry.js";
import { selection } from "../../models/selection.js";
import { showsUnsynced } from "../../models/sync-status.js";
import { allTiles, initVirtual, setVirtualHooks, tilesOf, trackBox } from "./virtual.js";

/** A tile on the thread is re-placed when its size changes, and brought in when it scrolls into view. */
function watchTile(tile) {
	cardResize.observe(tile);
	watchCover(tile);
	revealOnScroll(tile);
	arriveTile(tile);
}

// Cards far from the screen leave the page and come back as they near it
// (views/thread/virtual.js). One that comes back is brought up to date: what
// changed while it was away (picked, synced, its link read) was painted only
// on the cards in the page.
let byId = { notes: null, map: null };
const noteOf = (id) => {
	if (byId.notes !== state.notes) byId = { notes: state.notes, map: new Map(state.notes.map((n) => [n.id, n])) };
	return byId.map.get(id);
};
setVirtualHooks({
	watch: (tile) => cardResize.observe(tile),
	unwatch: (tile) => cardResize.unobserve(tile),
	returned(tile) {
		const id = tile.dataset.id;
		const n = noteOf(id);
		tile.classList.toggle("tile--unsynced", !!n && showsUnsynced(n));
		tile.classList.toggle("tile--selected", selection.active && selection.ids.has(id));
		if (articleInFlight.has(id)) tile.dataset.fetching = articleInFlight.get(id);
		else delete tile.dataset.fetching;
	},
	shown() {
		if (searchWords.length) markSearchWords(threadInner, searchWords);
	},
});

function star(cls, w, h) {
	return `<img class="${cls}" src="/assets/star.svg" alt="" width="${w}" height="${h}">`;
}
// The thread's tiles, by the note they show. A note changed is a new object,
// so a tile kept here is always current for its note. While typing a search
// the thread reuses them instead of building every card again (and its
// pictures stay loaded), which keeps the search quick with many cards.
const tiles = new WeakMap();

// What the last search drew: the notes, in order. A search that finds the same
// cards again (more letters of a word already found) leaves the thread as it is.
let drawn = null;

// While Same Space is on: the cards in one grid, closest first (no days).
let flat = false;

// Whether the last draw was of a search: a search that starts brings its cards in afresh.
let wasSearch = false;

/** The notes by day (`activityDay`), newest day first; one unlabelled group (key null) with dates hidden. */
function groupByDay(notes) {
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
function daySection(key, continued = false) {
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

// Newest first; layoutDay() places them round the columns.
function addTiles(cards, group, onTile, { keep, reuse }) {
	group.forEach((n) => {
		const kept = reuse && tiles.get(n);
		const tile = kept || tileEl(n);
		// A kept card says whether its link is still loading now, not when it was made.
		if (kept && articleInFlight.has(n.id)) tile.dataset.fetching = articleInFlight.get(n.id);
		else if (kept) delete tile.dataset.fetching;
		// Same Space's "Started here" ring belongs to one drawing; the thread
		// adds it again below when it should still be there.
		if (kept) tile.classList.remove("tile--space-start");
		if (keep) tiles.set(n, tile);
		cards.appendChild(tile);
		onTile(tile);
	});
}

/**
 * The cards grouped by day, newest day first; inside a day, newest note first.
 * With dates hidden (Display > Show dates), everything is one group with no
 * label. `onTile` sees each tile as it's made. The home thread and a box on
 * the shelf both draw their cards with this; the thread keeps its tiles
 * (`keep`), and reuses them (`reuse`) while searching.
 */
export function dayGroups(notes, onTile, { keep = false, reuse = false } = {}) {
	const frag = document.createDocumentFragment();
	for (const [key, group] of groupByDay(notes)) {
		const day = daySection(key);
		addTiles(day.querySelector(".day__cards"), group, onTile, { keep, reuse });
		frag.appendChild(day);
	}
	return frag;
}

/* With hundreds of cards, building every one before showing any makes the
   thread slow to appear (after signing in, say). So the first cards go in
   at once and the rest follow a batch at a time while the browser is idle.
   A newer draw cancels the batches still waiting. */
const FIRST_CARDS = 24;
// The first cards are only what fills the screen: one column (a phone) needs
// far fewer than 24, and every card more made the opening freeze longer.
const FIRST_PER_COLUMN = 8;
const MORE_CARDS = 40;
// While idle, cards go in a few at a time and stop when the idle time is up,
// so a slow phone never freezes for long between taps.
const IDLE_CARDS = 4;
let drawGen = 0;

const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(() => fn(null), 16));

// "Found in your cards" comes in the middle of the scroll, again and again:
// a row of themes after every THEMES_EVERY cards, each row with groups of
// its own (views/thread/themes.js). `sinceThemes` counts the cards drawn
// since the last row (or the top); `themeRound` is which row comes next.
// Off (null) while searching, and once the rows have run out.
let sinceThemes = 0;
let themeRound = null;

/**
 * Adds cards to the end of the thread: into the last day if they belong to
 * it, else in new days. Every THEMES_EVERY cards a row of themes goes in
 * first, and the day it lands in the middle of carries on under it.
 */
function appendCards(notes, opts) {
	while (notes.length) {
		if (themeRound !== null && sinceThemes >= THEMES_EVERY) {
			const row = themesEl(themeRound);
			if (row) {
				threadInner.insertBefore(row, threadInner.querySelector(".offline-more"));
				themeRound++;
			} else themeRound = null;
			sinceThemes = 0;
		}
		const room = themeRound === null ? notes.length : Math.max(1, THEMES_EVERY - sinceThemes);
		appendRun(notes.slice(0, room), opts);
		sinceThemes += Math.min(room, notes.length);
		notes = notes.slice(room);
	}
}

function appendRun(notes, opts) {
	const anchor = threadInner.querySelector(".offline-more");
	for (const [key, group] of groupByDay(notes)) {
		// The day just before, if these cards are its own. After a row of
		// themes a day carries on in a new block with no heading of its own.
		const above = anchor.previousElementSibling;
		const last = above && above.classList.contains("day") ? above : null;
		let day = last && last.dataset.day === (key ?? "") ? last : null;
		if (!day) {
			const days = threadInner.querySelectorAll(":scope > .day");
			const prev = days[days.length - 1];
			day = daySection(key, !!prev && prev.dataset.day === (key ?? ""));
			threadInner.insertBefore(day, anchor);
		}
		const cards = day.querySelector(".day__cards");
		// No glide for cards that are only now arriving: they'd fly in from the corner.
		cards.classList.remove("day__cards--live");
		// Counted with the cards parked off the page (views/thread/virtual.js).
		const before = tilesOf(cards).length;
		addTiles(cards, group, (tile) => watchTile(tile), opts);
		trackBox(cards);
		// Only the new cards are measured and placed, under the ones already there.
		// (If a kept card moved in from earlier in the day, everything is placed again.)
		layoutDay(cards, tilesOf(cards).length === before + group.length ? before : 0);
		requestAnimationFrame(() => requestAnimationFrame(() => cards.classList.add("day__cards--live")));
	}
}

function drawRest(gen, notes, from, opts) {
	if (from >= notes.length) {
		// Every card is in: lay the days out once more, the gaps between cards
		// filled. Each card was measured as it came in, so none is read again.
		setGapFill(true);
		scheduleLayout({ measured: true });
		return;
	}
	whenIdle((deadline) => {
		if (gen !== drawGen) return;
		let to = from;
		do {
			const next = Math.min(notes.length, to + IDLE_CARDS);
			appendCards(notes.slice(to, next), opts);
			to = next;
		} while (to < notes.length && deadline && !deadline.didTimeout && deadline.timeRemaining() > 10);
		paintPicturesWaiting();
		markSearchWords(threadInner, searchWords);
		markOverflow();
		drawRest(gen, notes, to, opts);
	});
}

/** Grey shapes where cards will be, while the notes are on their way from Drive. */
function skeletonHTML() {
	const cols = columnCount();
	const heights = [180, 120, 240, 150, 210, 130, 170, 230, 140, 190, 160, 220];
	const count = cols === 1 ? 4 : cols * 3;
	const cards = heights
		.slice(0, count)
		.map((h) => `<div class="skeleton__card" style="height:${h}px"><span class="skeleton__line"></span><span class="skeleton__line skeleton__line--short"></span></div>`)
		.join("");
	return `<div class="skeleton" role="status" aria-label="Loading your notes">
      <div class="skeleton__head"><span class="skeleton__label"></span><span class="day__line"></span></div>
      <div class="skeleton__cards" style="--skeleton-cols:${cols}">${cards}</div>
    </div>`;
}

/** Draws the thread. `searching`: a search was typed; the cards already built are reused and don't animate. */
// The words of the search on show, marked on the cards (search-marks.js).
let searchWords = [];

/** Draws the thread, and times it for the Debug page (models/telemetry.js). */
export function renderThread(opts = {}) {
	const t0 = performance.now();
	try {
		drawThread(opts);
	} finally {
		const ms = performance.now() - t0;
		if (opts.searching) {
			metric("Search ms", ms);
			log("Search", `${allTiles().length} cards shown in ${Math.round(ms)}ms`, { level: "routine" });
		} else {
			metric("Thread draw ms", ms);
			log("Thread", `Drew ${allTiles().length} of ${state.notes.length} cards in ${Math.round(ms)}ms`, { level: "routine" });
		}
		if (ms > 1000) alert("warning", "Cards were slow to draw", `Drawing took ${Math.round(ms)}ms`);
	}
}

function drawThread({ keepScroll = false, searching = false } = {}) {
	const q = state.query.trim().toLowerCase();
	// Same Space: the cards near a card, in their order (views/thread/space.js).
	const space = q ? spaceResults(q, () => renderThread({ searching: true, keepScroll: true })) : null;
	window.dispatchEvent(new CustomEvent("sy-space-view", { detail: space }));
	flat = !!space;
	const visible = space ? space.notes : searchNotes(state.notes, q).sort(byActivity);
	const close = !!q && !space && lastSearchWasClose();
	// Close matches don't hold the words as typed: nothing to mark.
	const asked = q && !close ? parseQuery(q) : null;
	searchWords = asked ? [...asked.words, ...asked.hues.map((h) => h.word)] : [];
	if (searching) {
		const key = `${q ? "?" : ""}${close ? "~" : ""}${space ? `${q}|${spaceView.lean}|${space.status}|${(searchSpace() && searchSpace().trail || []).length}` : ""}${searchWords.join(",")}|${visible.map((n) => n.id).join(" ")}`;
		// The same cards, and the board shown or not as before: nothing to draw.
		if (drawn && drawn.notes === state.notes && drawn.key === key) return;
		drawn = { notes: state.notes, key };
	} else {
		drawn = null;
		// The shelf shows the same cards: an open box redraws with the thread.
		// (A search changes no notes, so it leaves the shelf alone.)
		refreshShelf();
	}
	initVirtual();
	const gen = ++drawGen;
	const prevTop = thread.scrollTop;
	// Where home was: at the doorway, or down among the cards.
	const wasAtDoor = atDoor() || prevTop < doorHeight() / 2;
	const starting = !!q && !wasSearch;
	wasSearch = !!q;
	setSlowReveal(!!q);
	// The doorway's "Your cards" shows once there are cards to go to.
	doorMore.hidden = !state.homeScroll || !state.notes.length;
	const before = searching ? new Map() : cardRects();
	cardResize.disconnect();
	cardResize.observe(threadInner);
	if (!reader.classList.contains("reader--open")) att.stopAudio();
	threadInner.innerHTML = "";
	threadInner.className = "thread__inner";

	if (!state.notes.length && state.loadingNotes) {
		threadInner.innerHTML = skeletonHTML();
		syncDoor();
		return;
	}

	if (!state.notes.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `
      <div class="empty">
        ${star("empty__star", 103, 100)}
        <img class="empty__logo" src="/assets/logo.svg" alt="Sincerely Yours">
        <p>Start writing and it will appear here!</p>
      </div>`;
		syncDoor();
		return;
	}

	if (!visible.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `<div class="empty">${star("empty__star", 79, 77)}<p></p></div>`;
		threadInner.querySelector(".empty p").textContent = space ? spaceEmptyText(space) : "Nothing matches that search.";
		if (space) threadInner.prepend(spaceBarEl(space, (searchSpace() && searchSpace().trail || []).length));
		thread.scrollTop = 0;
		syncDoor();
		return;
	}

	const opts = { keep: true, reuse: searching };
	// A spelling slip was forgiven: say so over the cards.
	if (close) {
		const note = document.createElement("p");
		note.className = "search-close";
		note.setAttribute("role", "status");
		note.textContent = "Nothing has those exact words. Here are close matches.";
		threadInner.append(note);
	}
	let shown = Math.min(visible.length, FIRST_CARDS, columnCount() * FIRST_PER_COLUMN);
	const frag = dayGroups(visible.slice(0, shown), (tile) => watchTile(tile), opts);
	// Card pictures load lazily (when near the screen), but the first row or
	// two are on screen now: those load at once, the very first one ahead of
	// the rest, so the opening screen is whole sooner.
	const firstImgs = [...frag.querySelectorAll(".tile")].slice(0, columnCount() * 2).flatMap((t) => [...t.querySelectorAll('img[loading="lazy"]')]);
	firstImgs.forEach((img, i) => {
		img.loading = "eager";
		if (i === 0) img.fetchPriority = "high";
	});
	// The cork board of pinned cards heads the thread (not while searching).
	const board = q ? null : boardEl();
	// Same Space's bar over its cards.
	if (space) {
		threadInner.classList.add("thread__inner--space");
		// The card it was opened from, first, ringed.
		if (space.start && visible[0] === space.start) frag.querySelector(`.tile[data-id="${CSS.escape(space.start.id)}"]`)?.classList.add("tile--space-start");
		frag.prepend(spaceBarEl(space, (searchSpace() && searchSpace().trail || []).length));
	}
	// Above it, what was written on this day in other years.
	const past = q ? [] : onThisDay();
	if (past.length) {
		const box = document.createElement("section");
		box.className = "onthisday";
		box.setAttribute("aria-label", "On this day");
		const head = document.createElement("h2");
		head.className = "onthisday__title";
		head.textContent = "On this day";
		const list = document.createElement("div");
		list.className = "onthisday__list";
		for (const { note, years } of past) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "onthisday__item";
			b.dataset.nav = `note/${note.id}`;
			const when = document.createElement("span");
			when.className = "onthisday__when";
			when.textContent = years === 1 ? "A year ago" : `${years} years ago`;
			const name = document.createElement("span");
			name.className = "onthisday__name";
			name.textContent = shortName(note);
			b.append(when, name);
			list.append(b);
		}
		box.append(head, list);
		frag.prepend(box);
	}
	if (board) {
		frag.prepend(board);
		board.querySelectorAll(".tile").forEach((t) => cardResize.observe(t));
	}
	// Groups found in what's saved come in the middle of the scroll: a row
	// after every fifty cards (appendCards), never over the first ones.
	sinceThemes = shown;
	themeRound = q ? null : 0;
	// A theme's cards: over them, the way to make the theme a box.
	const themeBar = q && !space ? themeBarEl(q, visible.length) : null;
	if (themeBar) frag.prepend(themeBar);
	// Today's lost star (Settings > AI): an old card close to what was saved today.
	const lost = q ? null : lostStarEl();
	if (lost) frag.prepend(lost);
	// Shown once a picture couldn't load offline (views/offline.js).
	const more = Object.assign(document.createElement("p"), { className: "offline-more", textContent: "Some older pictures are waiting. Go online to see them.", hidden: true });
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.append(more, end);
	threadInner.appendChild(frag);
	threadInner.querySelectorAll(".day__cards").forEach(trackBox);
	paintSyncMarks();
	paintPicturesWaiting();

	// Cards still to come change the gaps: they're filled once every card is in (drawRest).
	setGapFill(shown >= visible.length);
	layoutCards();
	// Staying where the reader was: draw enough cards to reach that far down first.
	while (keepScroll && shown < visible.length && thread.scrollHeight < prevTop + thread.clientHeight * 2) {
		const to = Math.min(visible.length, shown + MORE_CARDS);
		appendCards(visible.slice(shown, to), opts);
		shown = to;
	}
	// A search starts at its first card; home, at the doorway if that's where
	// it was, else at the newest cards (a card just saved shows).
	thread.scrollTop = keepScroll ? prevTop : q || wasAtDoor || searching ? 0 : doorHeight();
	syncDoor();
	// A search that has just begun: its cards arrive afresh, slowly.
	if (starting) resetReveal(threadInner);
	flipCards(before);
	// Turn the glide on only after the first placement, so fresh cards
	// don't fly in from the corner.
	requestAnimationFrame(() => threadInner.querySelectorAll(".day__cards").forEach((b) => b.classList.add("day__cards--live")));
	markOverflow();
	markSearchWords(threadInner, searchWords);
	drawRest(gen, visible, shown, opts);
}

/**
 * Puts the lost star in place, or takes it away, without drawing every card
 * again (Same Space getting ready after a start or a sync, or the setting
 * turned on or off). Only on home with no search on.
 */
export function refreshLostStar() {
	if (state.query || threadInner.classList.contains("thread__inner--empty") || !threadInner.querySelector(".day")) return;
	const old = threadInner.querySelector(":scope > .lost-star");
	const next = lostStarEl();
	if (next) {
		if (old) old.replaceWith(next);
		else threadInner.prepend(next);
	} else old?.remove();
	markOverflow();
}
