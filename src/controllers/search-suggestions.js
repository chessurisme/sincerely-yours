// Typing "#" in the search box suggests tags; typing "type:" suggests the
// kinds of card ("type:audio"), which become a chip once picked.
import { CARD_TYPES, NOTE_TYPES } from "../models/card-types.js";
import { allTags } from "../models/tags.js";
import { $ } from "../views/dom.js";
import { searchInput } from "../views/elements.js";

export function initSearchSuggestions() {
	searchInput.addEventListener("input", () => {
		const v = searchInput.value;
		let options = [];
		if (/(?:^|\s)type:[^\s]*$/i.test(v)) {
			const before = v.replace(/type:[^\s]*$/i, "");
			options = [...CARD_TYPES, ...NOTE_TYPES, "document"].map((t) => `${before}type:${t} `);
		} else if (v.includes("#")) {
			const before = v.replace(/#[^\s#]*$/, "");
			options = [...new Set(allTags().map((t) => t.replace(/\s+/g, "-")))].slice(0, 60).map((t) => `${before}#${t}`);
		} else return;
		$("#search-tags").replaceChildren(...options.map((value) => Object.assign(document.createElement("option"), { value })));
	});
}
