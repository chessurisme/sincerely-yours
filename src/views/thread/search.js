// The search box: its clear button, and its chips. A kind of card
// ("type:audio") and each tag ("#travel") searched for shows as a chip at the
// start of the box, the kind first with its icon; the text typed starts after
// them. A tap on a chip (or Backspace at the start of the box) takes it off.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { $ } from "../dom.js";
import { searchInput, searchWrap } from "../elements.js";

const chipsBox = $("#search-chips");
let type = ""; // the kind of card searched for, or ""
let tags = []; // the tags searched for, in the order they were added

export const searchType = () => type;
export const searchTags = () => tags.slice();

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
	if (type) chips.push(chip({ chipType: type }, typeIcon(type, "search__chip-icon"), TYPE_LABEL[type], `Only ${TYPE_LABEL[type]} cards. Remove`));
	for (const t of tags) chips.push(chip({ chipTag: t }, `<span class="search__chip-hash" aria-hidden="true">#</span>`, t, `Tag ${t}. Remove`));
	chipsBox.replaceChildren(...chips);
	chipsBox.hidden = !chips.length;
	searchWrap.classList.toggle("search--typed", chips.length > 0);
	// The text starts after the chips.
	if (chips.length) searchWrap.style.setProperty("--type-w", `${chipsBox.offsetWidth + 8}px`);
	else searchWrap.style.removeProperty("--type-w");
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

/** Takes off a chip: the type (`{ type: true }`) or a tag. */
export function removeSearchChip({ type: isType, tag }) {
	if (isType) type = "";
	else tags = tags.filter((t) => t !== tag);
	drawChips();
}

/** Takes off the last chip (Backspace at the start of the box); false when there's none. */
export function popSearchChip() {
	if (tags.length) tags.pop();
	else if (type) type = "";
	else return false;
	drawChips();
	return true;
}

export function setSearchChips(t, list) {
	type = t || "";
	tags = [...new Set(list || [])];
	drawChips();
}

export function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value || !!type || tags.length > 0);
}
