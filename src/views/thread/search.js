// The search box: its clear button, and the type chip ("type:audio" becomes
// a chip at the start of the box, with the type's icon and name).
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { $ } from "../dom.js";
import { searchInput, searchWrap } from "../elements.js";

const chip = $("#search-type");

/** The type the search is narrowed to, or "". */
export function searchType() {
	return chip.hidden ? "" : chip.dataset.type || "";
}

export function setSearchType(type) {
	chip.hidden = !type;
	chip.dataset.type = type || "";
	searchWrap.classList.toggle("search--typed", !!type);
	if (type) {
		chip.innerHTML = `${typeIcon(type, "search__type-icon")}<span></span><svg class="icon icon--12" aria-hidden="true"><use href="#i-x" /></svg>`;
		chip.querySelector("span").textContent = TYPE_LABEL[type];
		chip.setAttribute("aria-label", `Only ${TYPE_LABEL[type]} cards. Remove`);
		chip.title = `type:${type}`;
		// The text starts after the chip.
		searchWrap.style.setProperty("--type-w", `${chip.offsetWidth + 8}px`);
	} else {
		searchWrap.style.removeProperty("--type-w");
	}
	syncSearchState();
}

export function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value || !!searchType());
}
