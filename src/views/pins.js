// The pinned cards on Home (models/board.js), and their names in the side
// panel. On Home they're a quiet row of small faces with the name under each,
// the newest pin first, like a shelf of recent work. Only the first few are
// drawn; "See all" opens the rest on Cards. They're drawn again only when a
// pinned card changes, not on every change to the cards.
import { boardNotes } from "../models/board.js";
import { shortName } from "../models/on-this-day.js";
import { state } from "../models/state.js";
import { tileEl } from "./cards/card.js";
import { $ } from "./dom.js";

/** How many faces Home draws: each one is a real card, so a few, not all. */
export const PINS_SHOWN = 12;

export const pinsRow = $("#pins");
const doorMore = $("#door-more");
const sideGroup = $("#side-pins-group");
const sideList = $("#side-pins");
const sideName = $("#side-name");

// What was drawn last: the pinned cards' ids and when each last changed.
let drawnSig = "";
let drawnName = null;

/** A pinned card on Home: its face in a small frame, its name under it. */
function pinEl(n) {
	const tile = tileEl(n);
	tile.classList.add("home-pin");
	// The whole of it is one link: the face inside is a picture of the card,
	// so its checkboxes and links don't take taps or focus of their own.
	tile.tabIndex = 0;
	tile.setAttribute("role", "link");
	const frame = document.createElement("div");
	frame.className = "home-pin__frame";
	frame.inert = true;
	frame.append(...tile.childNodes);
	const name = document.createElement("p");
	name.className = "home-pin__name";
	name.textContent = shortName(n);
	tile.append(frame, name);
	return tile;
}

function sideItem(n) {
	const li = document.createElement("li");
	const b = document.createElement("button");
	b.type = "button";
	b.className = "side__link";
	b.dataset.nav = `note/${n.id}`;
	b.dataset.sidePath = `note/${n.id}`;
	b.textContent = shortName(n);
	li.append(b);
	return li;
}

/** Puts the pinned cards on Home and in the side panel, if they changed. */
export function renderPins() {
	if (drawnName !== state.name) {
		drawnName = state.name;
		sideName.textContent = state.name || "Profile";
	}
	const notes = boardNotes();
	const sig = notes.map((n) => `${n.id}@${n.updatedAt}`).join(" ");
	// The "All your cards" link under Home's row, once there are cards.
	doorMore.hidden = !state.notes.length;
	if (sig === drawnSig) return;
	drawnSig = sig;

	sideGroup.hidden = !notes.length;
	sideList.replaceChildren(...notes.map(sideItem));

	pinsRow.hidden = !notes.length;
	if (!notes.length) {
		pinsRow.replaceChildren();
		return;
	}
	const head = document.createElement("div");
	head.className = "home-pins__head";
	const title = document.createElement("h2");
	title.className = "home-pins__title";
	title.textContent = "Pinned";
	head.append(title);
	if (notes.length > 1) {
		const all = document.createElement("button");
		all.type = "button";
		all.className = "home-pins__all";
		all.dataset.pinsAll = "";
		all.textContent = notes.length > PINS_SHOWN ? `See all ${notes.length}` : "See all";
		head.append(all);
	}
	const row = document.createElement("div");
	row.className = "home-pins__row";
	row.append(...notes.slice(0, PINS_SHOWN).map(pinEl));
	pinsRow.replaceChildren(head, row);
}
