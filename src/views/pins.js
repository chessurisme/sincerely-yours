// Pinned Indexes, boxes and cards on Home and in the side panel. In the side panel a
// box can unfold to show its cards. Home shows the pins as small framed faces.
import { boardNotes } from "../models/board.js";
import { backLabel, cardsBack } from "../models/come-back.js";
import { cardsUnder } from "../models/index-rules.js";
import { SURPRISE_MIN_CARDS } from "../models/door.js";
import { shortName } from "../models/on-this-day.js";
import { orderBoxes } from "../models/shelf.js";
import { withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { tileEl } from "./cards/card.js";
import { $ } from "./dom.js";
import { cardRow } from "./side-cards.js";
import { boxArt, shownIn } from "./shelf.js";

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
function boxRow(box, notes, folded) {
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
	const more = document.createElement("button");
	more.type = "button";
	more.className = "side__more";
	more.dataset.boxMore = box.id;
	more.setAttribute("aria-label", `Options for ${box.name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.setAttribute("aria-expanded", "false");
	more.innerHTML = svg("ellipsis", "");
	head.append(fold, link, more);
	const list = document.createElement("ul");
	list.className = "side__list side__sub";
	list.id = listId;
	list.hidden = folded;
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

/** A pinned Index in the side panel: its icon and name, a link to its page. */
function indexRow(index) {
	const li = document.createElement("li");
	li.className = "side__row";
	li.dataset.indexRow = index.id;
	const b = document.createElement("button");
	b.type = "button";
	b.className = "side__link";
	b.dataset.nav = `index/${index.id}`;
	b.dataset.sidePath = `index/${index.id}`;
	b.innerHTML = svg("list-tree", "side__kind");
	const label = document.createElement("span");
	label.className = "side__title";
	label.textContent = index.name;
	b.append(label);
	const more = document.createElement("button");
	more.type = "button";
	more.className = "side__more";
	more.dataset.indexMore = index.id;
	more.setAttribute("aria-label", `Options for ${index.name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.setAttribute("aria-expanded", "false");
	more.innerHTML = svg("ellipsis", "");
	li.append(b, more);
	return li;
}

/** How many pins of each kind Home shows. */
export const PINS_SHOWN = 12;

export const pinsRow = $("#pins");
export const backRow = $("#come-back");
const doorMore = $("#door-more");
const doorSurprise = $("#door-surprise");
const doorToGo = $("#door-togo");
const sideGroup = $("#side-pins-group");
const sideList = $("#side-pins");
const sideName = $("#side-name");

// What was drawn last: the pinned cards' ids and when each last changed.
let drawnSig = "";
let drawnName = null;
let drawnHome = "";
let drawnBack = "";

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

/** A pinned box on Home opens the box on the Shelf, drawn as the Shelf draws it: its newest cards stacked. */
function boxPinEl(box, count) {
	const pin = document.createElement("button");
	pin.type = "button";
	pin.className = "home-pin home-pin--box";
	pin.dataset.nav = `shelf/${box.id}`;
	const frame = document.createElement("span");
	frame.className = "home-pin__frame home-pin__frame--box";
	frame.append(boxArt(shownIn(box)));
	const name = document.createElement("span");
	name.className = "home-pin__name";
	name.textContent = box.name;
	const total = document.createElement("span");
	total.className = "home-pin__box-count";
	total.textContent = `${count} card${count === 1 ? "" : "s"}`;
	pin.append(frame, name, total);
	return pin;
}

/** A pinned Index on Home opens its page: the Index's icon in the same frame a box has, its name and how many cards it reaches. */
function indexPinEl(index, count) {
	const pin = document.createElement("button");
	pin.type = "button";
	pin.className = "home-pin home-pin--box home-pin--index";
	pin.dataset.nav = `index/${index.id}`;
	const frame = document.createElement("span");
	frame.className = "home-pin__frame home-pin__frame--box home-pin__frame--index";
	frame.innerHTML = `<svg class="icon home-pin__index-icon" aria-hidden="true"><use href="#i-list-tree" /></svg>`;
	const name = document.createElement("span");
	name.className = "home-pin__name";
	name.textContent = index.name;
	const total = document.createElement("span");
	total.className = "home-pin__box-count";
	total.textContent = `${count} card${count === 1 ? "" : "s"}`;
	pin.append(frame, name, total);
	return pin;
}

/** How far the cards are from opening Surprise Me; gone once it opens, and before the first card. */
function paintToGo(count) {
	doorToGo.hidden = !count || count >= SURPRISE_MIN_CARDS;
	if (doorToGo.hidden) return;
	doorToGo.lastElementChild.value = count;
	doorToGo.firstElementChild.textContent = `Surprise Me: ${count} of ${SURPRISE_MIN_CARDS} cards`;
	doorToGo.title = `Surprise Me opens at ${SURPRISE_MIN_CARDS} cards`;
}

/** The cards whose day has come (models/come-back.js), over the pins, each with a way to put it away. */
function renderBack() {
	const notes = withoutPrivate(cardsBack(state.notes));
	const sig = JSON.stringify([dayKey(), notes.map((n) => `${n.id}@${n.updatedAt}`)]);
	if (sig === drawnBack) return;
	drawnBack = sig;
	backRow.hidden = !notes.length;
	if (!notes.length) return void backRow.replaceChildren();
	const head = document.createElement("div");
	head.className = "home-pins__head";
	const title = document.createElement("h2");
	title.className = "home-pins__title";
	title.id = "come-back-title";
	title.textContent = "Back for you";
	head.append(title);
	const row = document.createElement("div");
	row.className = "home-pins__row";
	row.append(
		...notes.map((n) => {
			const item = document.createElement("div");
			const away = document.createElement("button");
			away.type = "button";
			away.className = "home-pins__all";
			away.dataset.putAway = n.id;
			away.textContent = "Put away";
			away.setAttribute("aria-label", `Put away ${shortName(n)}`);
			away.title = `Came back ${backLabel(n.backOn)}`;
			item.append(pinEl(n), away);
			return item;
		}),
	);
	backRow.replaceChildren(head, row);
}

/** Puts the pinned boxes and cards on Home and in the side panel, if they changed. */
export function renderPins() {
	if (drawnName !== state.name) {
		drawnName = state.name;
		sideName.textContent = state.name || "Profile";
	}
	// Private cards are not shown pinned either (models/private-cards.js).
	const notes = withoutPrivate(boardNotes());
	const boxes = orderBoxes(state.boxes.filter((b) => b.pinnedAt)).map((box) => ({ box, cards: shownIn(box) }));
	const noteSig = notes.map((n) => `${n.id}@${n.updatedAt}`).join(" ");
	const boxSig = boxes.map(({ box, cards }) => [box.id, box.updatedAt, cards.length, cards.slice(0, BOX_ROWS).map((n) => `${n.id}@${n.updatedAt}`)]);
	// Pinned Indexes lead the side panel's Pinned group, the last pinned first.
	const indexes = (state.indexes || []).filter((x) => x.pinnedAt).sort((a, b) => (a.pinnedAt < b.pinnedAt ? 1 : -1));
	// Pinned Indexes lead Home's row too, each with how many cards it reaches (its sections' too).
	const noteIds = new Set(state.notes.map((n) => n.id));
	const homeIndexes = indexes.slice(0, PINS_SHOWN).map((index) => ({ index, count: cardsUnder(state.indexes, index.id, noteIds).size }));
	const sig = JSON.stringify([noteSig, boxSig, indexes.map((x) => [x.id, x.name]), homeIndexes.map((x) => x.count)]);
	// The "All your cards" link under Home's row, once there are cards.
	doorMore.hidden = !state.notes.length;
	doorSurprise.hidden = state.notes.length < SURPRISE_MIN_CARDS;
	paintToGo(state.notes.length);
	renderBack();
	if (sig === drawnSig) return;
	drawnSig = sig;

	const folded = foldedSide();
	sideGroup.hidden = !notes.length && !boxes.length && !indexes.length;
	sideList.hidden = folded.has("pinned");
	sideGroup.querySelector("[data-side-fold]").setAttribute("aria-expanded", String(!sideList.hidden));
	sideList.replaceChildren(...indexes.map(indexRow), ...boxes.map(({ box, cards }) => boxRow(box, cards, folded.has(box.id))), ...notes.map(cardRow));
	const homeBoxes = boxes.slice(0, PINS_SHOWN);
	const homeSig = JSON.stringify([noteSig, homeIndexes.map(({ index, count }) => [index.id, index.name, count]), boxes.length, homeBoxes.map(({ box, cards }) => [box.id, box.name, cards.length, cards.slice(0, 4).map((n) => `${n.id}@${n.updatedAt}`)])]);
	if (homeSig === drawnHome) return;
	drawnHome = homeSig;

	pinsRow.hidden = !notes.length && !boxes.length && !homeIndexes.length;
	if (pinsRow.hidden) {
		pinsRow.replaceChildren();
		return;
	}
	const head = document.createElement("div");
	head.className = "home-pins__head";
	const title = document.createElement("h2");
	title.className = "home-pins__title";
	title.id = "home-pins-title";
	title.textContent = "Pinned";
	head.append(title);
	const links = document.createElement("div");
	links.className = "home-pins__links";
	if (notes.length > 1) {
		const all = document.createElement("button");
		all.type = "button";
		all.className = "home-pins__all";
		all.dataset.pinsAll = "";
		all.textContent = boxes.length ? "See all pinned cards" : notes.length > PINS_SHOWN ? `See all ${notes.length}` : "See all";
		links.append(all);
	}
	if (boxes.length > PINS_SHOWN) {
		const all = document.createElement("button");
		all.type = "button";
		all.className = "home-pins__all";
		all.dataset.nav = "shelf";
		all.textContent = "See all boxes";
		links.append(all);
	}
	if (links.childElementCount) head.append(links);
	const row = document.createElement("div");
	row.className = "home-pins__row";
	row.append(...homeIndexes.map(({ index, count }) => indexPinEl(index, count)), ...homeBoxes.map(({ box, cards }) => boxPinEl(box, cards.length)), ...notes.slice(0, PINS_SHOWN).map(pinEl));
	pinsRow.replaceChildren(head, row);
}
