// The search in one Index's page (controllers/index-detail.js puts it there): it
// looks only through that Index's cards, its sections' too, and the notes on
// them (models/index-search.js). Its chips are the kinds and tags this Index
// has; they show only while the search is in use, so the page stays plain. Once
// it isn't, just the ones picked stay, since they still narrow what is shown.
import { cardsInside, asCardsQuery, isFiltering, noFilter, searchInside } from "../models/index-search.js";
import { entryFacts } from "../models/indexes.js";
import { typeIcon } from "../models/card-types.js";
import { asksForPrivate } from "../models/private-cards.js";
import { parseQuery } from "../models/search.js";
import { state } from "../models/state.js";
import { coarsePointer } from "../views/media-queries.js";
import { typePlural } from "../views/thread/search-suggest.js";
import { foundEl } from "./index-tree.js";
import { showSearch } from "./search.js";

/** Leaving the search waits this long, so a press on a card lands on it before the page moves up. */
const LEAVE = 60;
/** Typing waits this long before the cards are drawn: a wall of them takes a moment. */
const WAIT = 120;

// The search of each Index opened, by its id: a card opened from the results
// comes back to them, and so does another tab. Closed on going back to the list.
const finds = new Map();
let pressing = false;
document.addEventListener("pointerdown", () => (pressing = true), true);
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => (pressing = false), true);
export const closeFinds = () => finds.clear();

const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
const sprite = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/**
 * The search box of `index`, its chips and its line of words, to put on the
 * page: `{ box, chips, status, found }`. `found` is what a search left on
 * shows (null with none). `show(found)` is called on every change after that.
 * The same box is handed back each time, so drawing the page again keeps what is typed.
 */
export function findBar(index, { hooks, show }) {
	let find = finds.get(index.id);
	if (!find) finds.set(index.id, (find = makeFind()));
	Object.assign(find, { index, hooks, show });
	find.input.setAttribute("aria-label", `Search in ${index.name}`);
	// The page drawn again can take the focus away without a word: look once it is up.
	find.leave();
	return { box: find.box, chips: find.chips, status: find.status, found: paint(find) };
}

function makeFind() {
	const find = { filter: noFilter(), open: false, timer: 0, leaving: 0, inside: null, box: el("div", "index-find index-search"), chips: el("div", "index-search__chips"), status: el("div", "index-search__status") };
	find.box.setAttribute("role", "search");
	find.box.innerHTML = sprite("search");
	const input = (find.input = el("input"));
	Object.assign(input, { type: "search", placeholder: "Search this Index", autocomplete: "off", spellcheck: false, enterKeyHint: "search" });
	const clear = (find.clear = el("button", "index-search__clear"));
	clear.type = "button";
	clear.innerHTML = sprite("x");
	clear.setAttribute("aria-label", "Clear the search");
	find.box.append(input, clear);
	find.chips.setAttribute("role", "group");
	find.chips.setAttribute("aria-label", "Narrow by kind or tag");
	find.words = el("p", "index-search__words");
	find.words.setAttribute("role", "status");
	find.status.append(find.words);

	const now = () => {
		clearTimeout(find.timer);
		find.filter.text = input.value;
		find.show(paint(find));
	};
	const reset = () => {
		input.value = "";
		find.filter = noFilter();
		now();
	};
	// Out of the box, its chips and its words, the suggestions go. A press waits for its click first.
	const parts = [find.box, find.chips, find.status];
	find.leave = () => {
		clearTimeout(find.leaving);
		if (!find.open) return;
		find.leaving = setTimeout(() => {
			if (pressing) return find.leave();
			if (parts.some((p) => p.contains(document.activeElement))) return;
			find.open = false;
			paint(find);
		}, LEAVE);
	};
	for (const p of parts) p.addEventListener("focusout", find.leave);
	input.addEventListener("focus", () => {
		if (find.open) return;
		find.open = true;
		paint(find);
	});
	input.addEventListener("input", () => {
		clearTimeout(find.timer);
		find.timer = setTimeout(now, WAIT);
	});
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			now();
			// A phone's keyboard steps aside for the cards found.
			if (coarsePointer.matches) input.blur();
		} else if (e.key === "Escape") {
			// Once to clear the search, once more to put its chips away.
			e.preventDefault();
			e.stopPropagation();
			if (input.value || isFiltering(find.filter)) return reset();
			find.open = false;
			input.blur();
			paint(find);
		}
	});
	clear.addEventListener("click", () => {
		reset();
		input.focus({ preventScroll: true });
	});
	find.chips.addEventListener("click", (e) => {
		const chip = e.target.closest("[data-kind], [data-tag]");
		if (!chip) return;
		const { kind, tag } = chip.dataset;
		const f = find.filter;
		// One kind at a time, since a card has one; tags add up.
		if (kind) f.type = f.type === kind ? "" : kind;
		else f.tags = f.tags.includes(tag) ? f.tags.filter((t) => t !== tag) : [...f.tags, tag];
		now();
		// Drawn again: the same chip keeps the focus.
		find.chips.querySelector(kind ? `[data-kind="${CSS.escape(kind)}"]` : `[data-tag="${CSS.escape(tag)}"]`)?.focus({ preventScroll: true });
	});
	return find;
}

/** The Index's cards to look through, worked out again only when a card or an Index changed. */
function insideOf(find) {
	const kept = find.inside;
	if (kept?.notes === state.notes && kept.indexes === state.indexes) return kept.cards;
	const cards = cardsInside(find.index, state.notes, new Map(state.indexes.map((x) => [x.id, x])), entryFacts());
	find.inside = { notes: state.notes, indexes: state.indexes, cards };
	return cards;
}

/** Draws the chips and the words, and gives back the cards found (null with nothing asked). */
function paint(find) {
	const { filter, index } = find;
	const on = isFiltering(filter);
	const { found, types, tags } = find.open || on ? searchInside(insideOf(find), filter, state.notes) : { found: [], types: [], tags: [] };
	find.clear.hidden = !on;
	const left = find.chips.scrollLeft;
	const kinds = find.open ? types : types.filter((t) => t.key === filter.type);
	const marks = find.open ? tags : tags.filter((t) => filter.tags.includes(t.key));
	find.chips.replaceChildren(...kinds.map((t) => chipEl("kind", t, typePlural(t.key), typeIcon(t.key, "suggest-chip__icon"), filter.type === t.key)), ...marks.map((t) => chipEl("tag", t, t.key, `<span class="suggest-chip__hash" aria-hidden="true">#</span>`, filter.tags.includes(t.key))));
	find.chips.scrollLeft = left;
	find.chips.hidden = !find.chips.childElementCount;
	find.status.hidden = !on;
	find.words.textContent = !on ? "" : found.length ? `${found.length} ${found.length === 1 ? "card" : "cards"} found` : `Nothing found in ${index.name}.`;
	find.status.querySelector("button")?.remove();
	if (!on) return null;
	if (found.length) return foundEl(find.hooks, index, found, asksForPrivate(parseQuery(filter.text)));
	if (!find.open) return el("div");
	const all = el("button", "index-tree__add", "Search all cards");
	all.type = "button";
	all.addEventListener("click", () => showSearch(asCardsQuery(filter)));
	find.status.append(all);
	return el("div");
}

function chipEl(what, { key, n }, label, icon, on) {
	const b = el("button", "suggest-chip index-search__chip");
	b.type = "button";
	b.dataset[what] = key;
	b.setAttribute("aria-pressed", String(on));
	b.innerHTML = `${icon}<span></span>`;
	b.lastElementChild.textContent = label;
	b.append(el("span", "index-search__n", String(n)));
	return b;
}
