// The reader's Same Day tab: the other cards saved on the day this one was
// (models/same-day.js), drawn as cards, with a button to see the whole day in
// Cards. Drawn only while the tab is open: a busy day's faces and pictures
// would slow every card opened. The taps are in controllers/reader/same-day.js.
import { shortName } from "../../models/on-this-day.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { sameDayCards } from "../../models/same-day.js";
import { state } from "../../models/state.js";
import { fullDate } from "../../utils/format.js";
import { tileEl } from "../cards/card.js";
import { $ } from "../dom.js";
import "../../styles/reader/same-day.css";

/** How many cards the tab draws; the button shows them all. */
const SHOWN = 24;

// What the pane holds, so the same day isn't drawn again on every small change.
let drawn = "";

const cardsNow = (n) => (n ? sameDayCards(state.notes, n) : []);

/** Whether a card has others from its day (the tab is hidden without them). */
export const hasSameDay = (n) => cardsNow(n).length > 0;

/** One card: its own face as a single link, so its checkboxes and links take no taps here. */
function dayTile(n) {
	const tile = tileEl(n);
	tile.dataset.openNote = n.id;
	tile.tabIndex = 0;
	tile.setAttribute("role", "link");
	for (const part of tile.children) part.inert = true;
	const name = document.createElement("span");
	name.className = "sr-only";
	name.textContent = shortName(n);
	tile.append(name);
	return tile;
}

/** The tab with its count, and its cards while it is the open one. */
export function fillSameDay(n = currentReaderNote()) {
	const cards = cardsNow(n);
	const open = session.notesTab === "same-day";
	// Left open as its last card goes, the tab stays and says so.
	$("#tab-same-day").hidden = !cards.length && !open;
	$("#tab-same-day-count").textContent = cards.length ? String(cards.length) : "";
	if (!open || !n) return;
	const shown = cards.slice(0, SHOWN);
	const sig = JSON.stringify([n.id, n.dayKey, cards.length, shown.map((c) => `${c.id}@${c.updatedAt}`)]);
	if (sig === drawn) return;
	drawn = sig;
	const say = document.createElement("p");
	say.className = "same-day__say";
	const day = fullDate(n.createdAt);
	say.textContent = !cards.length ? `Nothing else was saved on ${day}.` : cards.length > SHOWN ? `${SHOWN} of ${cards.length} other cards from ${day}` : `Also saved on ${day}`;
	const see = document.createElement("button");
	see.type = "button";
	see.className = "lyrics__btn";
	see.dataset.openDay = n.dayKey;
	see.textContent = "See in Cards";
	const head = document.createElement("div");
	head.className = "same-day__head";
	head.append(say, see);
	const wall = document.createElement("div");
	wall.className = "same-day__cards";
	wall.append(...shown.map(dayTile));
	$("#pane-same-day").replaceChildren(head, wall);
}
