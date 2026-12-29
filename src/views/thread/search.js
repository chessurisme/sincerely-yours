// The search box: its clear button, and its chips. Same Space ("space:…")
// shows first, as a rainbow chip; then a kind of card ("type:audio") with its
// icon, then each tag ("#travel"); the text typed starts after them. A tap on
// a chip (or Backspace at the start of the box) takes it off. A search for
// private cards ("private", "nsfw", "hidden" or "is:private") shows a
// "private" chip, and Cards turns black like an incognito window. The finer
// filters ("is:read", "mood:nostalgic", "has:comment", "on:last-week"…) become
// chips too, with an icon or a mood dot and plain words (models/search-filters.js).
// Plain words come last, each a chip once Enter is pressed.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { PRIVATE_TAGS } from "../../models/private-cards.js";
import { filterChip, wordLabel } from "../../models/search-filters.js";
import { $ } from "../dom.js";
import { searchInput, searchWrap } from "../elements.js";
import { typePlural } from "./search-suggest.js";

const chipsBox = $("#search-chips");
let type = ""; // the kind of card searched for, or ""
let tags = []; // the tags searched for, in the order they were added
// Same Space: { id, images } (cards near a card) or { words } (cards that fit
// some words), with `label` (the card's name) and `trail` (the cards hopped
// through on the way, oldest first, for the stars in the chip). Or null.
let space = null;
let secret = false; // private cards asked for (the "private" chip)
let filters = []; // the finer filters, as searched ("is:read"), in the order added
let words = []; // plain words finished with Enter, as typed

// The text starts after the chips, by their width as drawn. Read when the
// browser lays them out, never right after drawing them: drawn while the bar
// was hidden (another view in front), they read 0 wide, and the words sat
// under them. A hidden bar reports 0 too, so that is skipped until it shows.
new ResizeObserver(([entry]) => {
	const width = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
	if (!chipsBox.hidden && width) searchWrap.style.setProperty("--type-w", `${Math.ceil(width) + 8}px`);
}).observe(chipsBox);

export const searchType = () => type;
export const searchTags = () => tags.slice();
export const searchSpace = () => space;
export const searchPrivate = () => secret;
export const searchFilters = () => filters.slice();
export const searchWords = () => words.slice();

/** The Same Space part of the search, as typed: "space:3f2a9c1d+images" or "space: rainy window". */
export function spaceQuery(s = space) {
	if (!s) return "";
	return s.words ? `space: ${s.words}` : `space:${s.id}${s.images ? "+images" : ""}`;
}

function spaceChip() {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "search__chip search__chip--space";
	b.dataset.chipSpace = "";
	// The words of "space: …" show in the bar over the cards; the chip stays short.
	const label = "Same Space";
	b.innerHTML = `<svg class="icon icon--12 search__chip-icon search__chip-galaxy" aria-hidden="true"><use href="#i-galaxy" /></svg><span class="search__chip-label"></span><span class="search__chip-trail" aria-hidden="true"></span><svg class="icon icon--12" aria-hidden="true"><use href="#i-x" /></svg>`;
	b.querySelector(".search__chip-label").textContent = label;
	// A tiny star for each card hopped through on the way here (up to five).
	const trail = b.querySelector(".search__chip-trail");
	(space.trail || []).slice(-5).forEach(() => trail.append(Object.assign(document.createElement("span"), { className: "search__chip-star" })));
	b.setAttribute("aria-label", space.words ? `Cards that fit “${space.words}”. Remove` : `Cards like ${space.label || "this card"}. Remove`);
	return b;
}

function chip(data, iconHTML, label, aria) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "search__chip";
	Object.assign(b.dataset, data);
	b.innerHTML = `${iconHTML}<span class="search__chip-label"></span><svg class="icon icon--12" aria-hidden="true"><use href="#i-x" /></svg>`;
	b.querySelector(".search__chip-label").textContent = label;
	b.setAttribute("aria-label", aria);
	return b;
}

function drawChips() {
	const chips = [];
	if (space) chips.push(spaceChip());
	if (secret) {
		const c = chip({ chipPrivate: "" }, '<svg class="icon icon--12 search__chip-icon" aria-hidden="true"><use href="#i-hat-glasses" /></svg>', "private", "Private cards. Remove");
		c.classList.add("search__chip--private");
		chips.push(c);
	}
	for (const q of filters) {
		const f = filterChip(q);
		if (!f) continue;
		const lead = f.mood !== undefined ? `<span class="search__chip-dot" data-mood="${f.mood}" aria-hidden="true"></span>` : `<svg class="icon icon--12 search__chip-icon" aria-hidden="true"><use href="#${f.icon}" /></svg>`;
		const c = chip({ chipFilter: q }, lead, f.label, `${f.label}. Remove`);
		c.classList.add("search__chip--filter");
		chips.push(c);
	}
	if (type) chips.push(chip({ chipType: type }, typeIcon(type, "search__chip-icon"), typePlural(type), `Only ${TYPE_LABEL[type]} cards. Remove`));
	for (const t of tags) chips.push(chip({ chipTag: t }, `<span class="search__chip-hash" aria-hidden="true">#</span>`, t, `Tag ${t}. Remove`));
	for (const w of words) {
		const c = chip({ chipWord: w }, "", wordLabel(w), `${wordLabel(w)}. Remove`);
		c.classList.add("search__chip--word");
		chips.push(c);
	}
	chipsBox.replaceChildren(...chips);
	chipsBox.hidden = !chips.length;
	searchWrap.classList.toggle("search--typed", chips.length > 0);
	if (!chips.length) searchWrap.style.removeProperty("--type-w");
	syncSearchState();
}

export function setSearchType(t) {
	type = t || "";
	drawChips();
}

export function addSearchTag(t) {
	if (t && !tags.includes(t)) tags.push(t);
	drawChips();
}

/** Adds a finer filter chip ("is:read"); only one the search knows (models/search-filters.js). */
export function addSearchFilter(word) {
	const f = filterChip(word);
	if (f && !filters.includes(f.query)) filters.push(f.query);
	drawChips();
}

const uniqueWords = (list) => list.filter((w, i) => list.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i);

/** Adds a chip for each plain word, and brings the newest into view: the row scrolls sideways when it is full. */
export function addSearchWords(list) {
	words = uniqueWords([...words, ...list]);
	drawChips();
	requestAnimationFrame(() => (chipsBox.scrollLeft = chipsBox.scrollWidth));
}

/** Shows or takes off the "private" chip. */
export function setSearchPrivate(on) {
	secret = !!on;
	drawChips();
}

/** Takes off a chip: Same Space (`{ space: true }`), private (`{ secret: true }`), the type (`{ type: true }`), a word (`{ word }`) or a tag. */
export function removeSearchChip({ type: isType, tag, space: isSpace, secret: isSecret, filter, word }) {
	if (word) words = words.filter((w) => w !== word);
	else if (filter) filters = filters.filter((f) => f !== filter);
	else if (isSpace) space = null;
	else if (isSecret) secret = false;
	else if (isType) type = "";
	else tags = tags.filter((t) => t !== tag);
	drawChips();
}

/** Sets the Same Space chip (null takes it off). */
export function setSearchSpace(s) {
	space = s ? { ...s } : null;
	drawChips();
}

/** Takes off the last chip (Backspace at the start of the box); false when there's none. */
export function popSearchChip() {
	if (words.length) words.pop();
	else if (tags.length) tags.pop();
	else if (type) type = "";
	else if (filters.length) filters.pop();
	else if (secret) secret = false;
	else if (space) space = null;
	else return false;
	drawChips();
	return true;
}

export function setSearchChips(t, list, s, priv = false, finer = [], plain = []) {
	type = t || "";
	filters = [...new Set(finer.map((w) => filterChip(w)?.query).filter(Boolean))];
	secret = !!priv;
	words = uniqueWords(plain);
	tags = [...new Set(list || [])];
	if (s !== undefined) space = s ? { ...s } : null;
	drawChips();
}

export function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value || !!type || tags.length > 0 || filters.length > 0 || words.length > 0 || !!space || secret);
	searchWrap.classList.toggle("search--space", !!space);
	// Looking through private cards: Cards turns black, like an incognito window (styles/components/private.css).
	$("#app").classList.toggle("search-incognito", secret || tags.some((t) => PRIVATE_TAGS.includes(t)));
}
