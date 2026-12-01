// The pinned cards on Home (models/board.js), and their names in the side
// panel, under the boxes pinned on the Shelf. A pinned box there is its name
// with a box icon, and its cards under it on a thin line; pointing at the icon
// turns it into a chevron that folds the box's cards away or opens them (kept
// on this device, controllers/side.js). On Home they're a quiet row of small faces with the name under each,
// the newest pin first, like a shelf of recent work. Only the first few are
// drawn; "See all" opens the rest on Cards. They're drawn again only when a
// pinned card changes, not on every change to the cards.
import { boardNotes } from "../models/board.js";
import { shortName } from "../models/on-this-day.js";
import { boxNotes, orderBoxes } from "../models/shelf.js";
import { state } from "../models/state.js";
import { tileEl } from "./cards/card.js";
import { $ } from "./dom.js";
import { cardRow } from "./side-cards.js";

/** How many of a pinned box's cards the side panel lists; "See all" opens the box. */
const BOX_ROWS = 8;
const FOLDED_KEY = "sy-side-folded";

/** The pinned boxes (and "pinned", for the whole group) folded away on this device. */
export function foldedSide() {
	try {
		return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) || "[]"));
	} catch (_) {
		return new Set();
	}
}

/** Folds a pinned box, or the whole group, away or open, and remembers it. */
export function setSideFold(id, open) {
	const folded = foldedSide();
	if (open) folded.delete(id);
	else folded.add(id);
	try {
		localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded]));
	} catch (_) {
		/* private mode: it opens again next time */
	}
}

const svg = (name, cls) => `<svg class="icon icon--16 ${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/** A pinned box in the side panel: its icon (a chevron on pointing) that folds it, its name, and its first cards under it. */
function boxRow(box, folded) {
	const li = document.createElement("li");
	li.className = "side__box";
	li.dataset.boxRow = box.id;
	const head = document.createElement("div");
	head.className = "side__row side__row--box";
	const listId = `side-box-${box.id}`;
	const fold = document.createElement("button");
	fold.type = "button";
	fold.className = "side__fold";
	fold.dataset.sideFold = box.id;
	fold.setAttribute("aria-expanded", String(!folded));
	fold.setAttribute("aria-controls", listId);
	fold.setAttribute("aria-label", `Show the cards in ${box.name}`);
	fold.title = folded ? "Open" : "Fold";
	fold.innerHTML = svg("archive", "side__fold-box") + svg("chevron-down", "side__fold-chev");
	const link = document.createElement("button");
	link.type = "button";
	link.className = "side__link";
	link.dataset.nav = `shelf/${box.id}`;
	link.dataset.sidePath = `shelf/${box.id}`;
	const name = document.createElement("span");
	name.className = "side__title";
	name.textContent = box.name;
	link.append(name);
	head.append(fold, link);
	const list = document.createElement("ul");
	list.className = "side__list side__sub";
	list.id = listId;
	list.hidden = folded;
	const notes = boxNotes(box);
	list.append(...notes.slice(0, BOX_ROWS).map(cardRow));
	if (notes.length > BOX_ROWS || !notes.length) {
		const more = document.createElement("li");
		more.className = "side__row";
		const b = document.createElement("button");
		b.type = "button";
		b.className = "side__link side__link--more";
		b.dataset.nav = `shelf/${box.id}`;
		b.textContent = notes.length ? `See all ${notes.length}` : "No cards yet";
		more.append(b);
		list.append(more);
	}
	li.append(head, list);
	return li;
}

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
let drawnHome = ""; // the same, for Home's row: a box's change leaves it alone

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

/** Puts the pinned cards on Home and in the side panel, if they changed. */
export function renderPins() {
	if (drawnName !== state.name) {
		drawnName = state.name;
		sideName.textContent = state.name || "Profile";
	}
	const notes = boardNotes();
	const boxes = orderBoxes(state.boxes.filter((b) => b.pinnedAt));
	const boxSig = boxes.map((b) => `${b.id}@${b.updatedAt}:${boxNotes(b).slice(0, BOX_ROWS + 1).map((n) => `${n.id}@${n.updatedAt}`).join(",")}`).join(" ");
	const sig = `${notes.map((n) => `${n.id}@${n.updatedAt}`).join(" ")}|${boxSig}`;
	// The "All your cards" link under Home's row, once there are cards.
	doorMore.hidden = !state.notes.length;
	if (sig === drawnSig) return;
	drawnSig = sig;

	const folded = foldedSide();
	sideGroup.hidden = !notes.length && !boxes.length;
	sideList.hidden = folded.has("pinned");
	sideGroup.querySelector("[data-side-fold]").setAttribute("aria-expanded", String(!sideList.hidden));
	sideList.replaceChildren(...boxes.map((b) => boxRow(b, folded.has(b.id))), ...notes.map(cardRow));
	if (sig.slice(0, sig.indexOf("|")) === drawnHome) return;
	drawnHome = sig.slice(0, sig.indexOf("|"));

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
