// The home thread: every note's card, grouped by day.
import * as att from "../../models/attachments.js";
import { activityDay, byActivity } from "../../models/note.js";
import { searchNotes } from "../../models/search.js";
import { state } from "../../models/state.js";
import { dayLabel } from "../../utils/dates.js";
import { articleInFlight } from "../../models/link-fetches.js";
import { tileEl } from "../cards/card.js";
import { thread, threadInner } from "../elements.js";
import { paintPicturesWaiting, paintSyncMarks } from "../offline.js";
import { reader } from "../reader/elements.js";
import { refreshShelf } from "../shelf.js";
import { boardEl } from "./board.js";
import { cardRects, cardResize, flipCards, layoutCards, markOverflow } from "./masonry.js";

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

/**
 * The cards grouped by day, newest day first; inside a day, newest note first.
 * With dates hidden (Display > Show dates), everything is one group with no
 * label. `onTile` sees each tile as it's made. The home thread and a box on
 * the shelf both draw their cards with this; the thread keeps its tiles
 * (`keep`), and reuses them (`reuse`) while searching.
 */
export function dayGroups(notes, onTile, { keep = false, reuse = false } = {}) {
	const days = new Map();
	if (state.showDates) {
		notes.forEach((n) => {
			const key = activityDay(n);
			if (!days.has(key)) days.set(key, []);
			days.get(key).push(n);
		});
	} else {
		days.set(null, notes);
	}

	const frag = document.createDocumentFragment();
	for (const [key, group] of days) {
		const day = document.createElement("section");
		day.className = "day";
		if (key === null) {
			day.innerHTML = `<div class="day__cards"></div>`;
		} else {
			day.innerHTML = `<div class="day__head"><span class="day__label"></span><span class="day__line"></span></div><div class="day__cards"></div>`;
			day.querySelector(".day__label").textContent = dayLabel(key);
		}
		// Newest first; layoutDay() places them round the columns.
		const cards = day.querySelector(".day__cards");
		group.forEach((n) => {
			const kept = reuse && tiles.get(n);
			const tile = kept || tileEl(n);
			// A kept card says whether its link is still loading now, not when it was made.
			if (kept && articleInFlight.has(n.id)) tile.dataset.fetching = articleInFlight.get(n.id);
			else if (kept) delete tile.dataset.fetching;
			if (keep) tiles.set(n, tile);
			cards.appendChild(tile);
			onTile(tile);
		});
		frag.appendChild(day);
	}
	return frag;
}

/** Draws the thread. `searching`: a search was typed; the cards already built are reused and don't animate. */
export function renderThread({ keepScroll = false, searching = false } = {}) {
	const q = state.query.trim().toLowerCase();
	const visible = searchNotes(state.notes, q).sort(byActivity);
	if (searching) {
		const key = `${q ? "?" : ""}${visible.map((n) => n.id).join(" ")}`;
		// The same cards, and the board shown or not as before: nothing to draw.
		if (drawn && drawn.notes === state.notes && drawn.key === key) return;
		drawn = { notes: state.notes, key };
	} else {
		drawn = null;
		// The shelf shows the same cards: an open box redraws with the thread.
		// (A search changes no notes, so it leaves the shelf alone.)
		refreshShelf();
	}
	const prevTop = thread.scrollTop;
	const before = searching ? new Map() : cardRects();
	cardResize.disconnect();
	cardResize.observe(threadInner);
	if (!reader.classList.contains("reader--open")) att.stopAudio();
	threadInner.innerHTML = "";
	threadInner.className = "thread__inner";

	if (!state.notes.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `
      <div class="empty">
        ${star("empty__star", 103, 100)}
        <img class="empty__logo" src="/assets/logo.svg" alt="Sincerely Yours">
        <p>Start writing and it will appear here!</p>
      </div>`;
		return;
	}

	if (!visible.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `<div class="empty">${star("empty__star", 79, 77)}<p>Nothing matches that search.</p></div>`;
		return;
	}

	const frag = dayGroups(visible, (tile) => cardResize.observe(tile), { keep: true, reuse: searching });
	// The cork board of pinned cards heads the thread (not while searching).
	const board = q ? null : boardEl();
	if (board) {
		frag.prepend(board);
		board.querySelectorAll(".tile").forEach((t) => cardResize.observe(t));
	}
	// Shown once a picture couldn't load offline (views/offline.js).
	const more = Object.assign(document.createElement("p"), { className: "offline-more", textContent: "Some older pictures are waiting. Go online to see them.", hidden: true });
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.append(more, end);
	threadInner.appendChild(frag);
	paintSyncMarks();
	paintPicturesWaiting();

	layoutCards();
	thread.scrollTop = keepScroll ? prevTop : 0;
	flipCards(before);
	// Turn the glide on only after the first placement, so fresh cards
	// don't fly in from the corner.
	requestAnimationFrame(() => threadInner.querySelectorAll(".day__cards").forEach((b) => b.classList.add("day__cards--live")));
	markOverflow();
}
