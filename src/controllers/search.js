// The search box: filtering the thread, and suggesting #tags.
import { CARD_TYPES } from "../models/card-types.js";
import { state } from "../models/state.js";
import { allTags } from "../models/tags.js";
import { $ } from "../views/dom.js";
import { searchClear, searchInput } from "../views/elements.js";
import { syncSearchState } from "../views/thread/search.js";
import { renderThread } from "../views/thread/thread.js";

let searchTimer = 0;

export function initSearch() {
	// Typing "#" in the search box suggests tags and card types.
	searchInput.addEventListener("input", () => {
		if (!searchInput.value.includes("#")) return;
		const before = searchInput.value.replace(/#[^\s#]*$/, "");
		const tags = [...new Set([...allTags().map((t) => t.replace(/\s+/g, "-")), ...CARD_TYPES])].slice(0, 60);
		$("#search-tags").replaceChildren(...tags.map((t) => Object.assign(document.createElement("option"), { value: `${before}#${t}` })));
	});
	searchInput.addEventListener("input", () => {
		syncSearchState();
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			state.query = searchInput.value;
			renderThread();
		}, 120);
	});
	searchInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") searchInput.blur();
	});
	searchClear.addEventListener("click", () => {
		searchInput.value = "";
		state.query = "";
		syncSearchState();
		renderThread();
		searchInput.blur();
	});
}
