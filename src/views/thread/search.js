// The search box's clear button.
import { searchInput, searchWrap } from "../elements.js";

export function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value);
}
