// Typing "#" in the search box suggests tags and card types.
import { CARD_TYPES } from "../models/card-types.js";
import { allTags } from "../models/tags.js";
import { $ } from "../views/dom.js";
import { searchInput } from "../views/elements.js";

export function initSearchSuggestions() {
	// Typing "#" in the search box suggests tags and card types.
	searchInput.addEventListener("input", () => {
		if (!searchInput.value.includes("#")) return;
		const before = searchInput.value.replace(/#[^\s#]*$/, "");
		const tags = [...new Set([...allTags().map((t) => t.replace(/\s+/g, "-")), ...CARD_TYPES])].slice(0, 60);
		$("#search-tags").replaceChildren(...tags.map((t) => Object.assign(document.createElement("option"), { value: `${before}#${t}` })));
	});
}
