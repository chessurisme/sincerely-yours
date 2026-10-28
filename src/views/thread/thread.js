// The home thread: every note's card, grouped by day.
import * as att from "../../models/attachments.js";
import { activityDay, byActivity } from "../../models/note.js";
import { matches } from "../../models/search.js";
import { state } from "../../models/state.js";
import { dayLabel } from "../../utils/dates.js";
import { tileEl } from "../cards/card.js";
import { thread, threadInner } from "../elements.js";
import { reader } from "../reader/elements.js";
import { stopPreview } from "../../controllers/card-preview.js";
import { refreshShelf } from "../shelf.js";
import { boardEl } from "./board.js";
import { cardRects, cardResize, flipCards, layoutCards, markOverflow } from "./masonry.js";

function star(cls, w, h) {
	return `<img class="${cls}" src="/assets/star.svg" alt="" width="${w}" height="${h}">`;
}

/**
 * The cards grouped by day, newest day first; inside a day, newest note first.
 * With dates hidden (Display > Show dates), everything is one group with no
 * label. `onTile` sees each tile as it's made. The home thread and a box on
 * the shelf both draw their cards with this.
 */
export function dayGroups(notes, onTile) {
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
			const tile = tileEl(n);
			cards.appendChild(tile);
			onTile(tile);
		});
		frag.appendChild(day);
	}
	return frag;
}

export function renderThread({ keepScroll = false } = {}) {
	// The shelf shows the same cards: an open box redraws with the thread.
	refreshShelf();
	const q = state.query.trim().toLowerCase();
	const prevTop = thread.scrollTop;
	const before = cardRects();
	cardResize.disconnect();
	cardResize.observe(threadInner);
	if (!reader.classList.contains("reader--open")) att.stopAudio();
	stopPreview();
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

	const visible = state.notes.filter((n) => matches(n, q)).sort(byActivity);
	if (!visible.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `<div class="empty">${star("empty__star", 79, 77)}<p>Nothing matches that search.</p></div>`;
		return;
	}

	const frag = dayGroups(visible, (tile) => cardResize.observe(tile));
	// The cork board of pinned cards heads the thread (not while searching).
	const board = q ? null : boardEl();
	if (board) {
		frag.prepend(board);
		board.querySelectorAll(".tile").forEach((t) => cardResize.observe(t));
	}
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.appendChild(end);
	threadInner.appendChild(frag);

	layoutCards();
	thread.scrollTop = keepScroll ? prevTop : 0;
	flipCards(before);
	// Turn the glide on only after the first placement, so fresh cards
	// don't fly in from the corner.
	requestAnimationFrame(() => threadInner.querySelectorAll(".day__cards").forEach((b) => b.classList.add("day__cards--live")));
	markOverflow();
}
