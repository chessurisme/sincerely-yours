// The search box: filtering the thread, and Back to clear a search.
import { state } from "../models/state.js";
import { searchClear, searchInput } from "../views/elements.js";
import { typeNamed } from "../models/card-types.js";
import { $ } from "../views/dom.js";
import { addSearchTag, popSearchChip, removeSearchChip, searchTags, searchType, setSearchChips, setSearchType, syncSearchState } from "../views/thread/search.js";
import { renderThread } from "../views/thread/thread.js";
import { parseHash } from "./router.js";

let searchTimer = 0;

// A search is a step in the browser's history, so Back clears it the way it
// leaves a page. The first query adds the step; typing more updates it in
// place, so one Back always returns to the notes as they were. Emptying the
// box (or ×) takes the step back out.
let searchLeaving = false; // our own history.back() is on its way
let searchHref = location.href; // to tell a step within home from a page change

export function searchHistory(q) {
	if (searchLeaving) return; // popstate picks this query up once the back lands
	const inSearch = !!(history.state && history.state.search);
	if (q.trim() && !inSearch) history.pushState({ search: q }, "");
	else if (q.trim()) history.replaceState({ ...history.state, search: q }, "");
	else if (inSearch) {
		searchLeaving = true;
		history.back();
	}
}

// "type:audio" and "#tag" in the box become chips and leave the text. While
// typing, a word waits for the space after it; Enter takes it as it is.
const TYPE_RE = /(?:^|\s)type:([^\s]+)(\s|$)/i;
const TAG_RE = /(?:^|\s)#([^\s#]+)(\s|$)/;

/** The whole search: the chips (type, then tags), then the text in the box. */
function fullQuery() {
	return [searchType() && `type:${searchType()}`, ...searchTags().map((t) => `#${t}`), searchInput.value].filter(Boolean).join(" ");
}

/** Moves finished "type:word" and "#tag" words from the box into chips; true when one moved. */
function pullChips(final = false) {
	let moved = false;
	for (let m = TYPE_RE.exec(searchInput.value); m && (final || m[2]); m = TYPE_RE.exec(searchInput.value)) {
		const type = typeNamed(m[1]);
		if (!type) break;
		searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
		setSearchType(type);
		moved = true;
	}
	for (let m = TAG_RE.exec(searchInput.value); m && (final || m[2]); m = TAG_RE.exec(searchInput.value)) {
		searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
		addSearchTag(m[1].toLowerCase());
		moved = true;
	}
	return moved;
}

/** Runs the search as the box and its chips now say. */
export function runSearch() {
	clearTimeout(searchTimer);
	state.query = fullQuery();
	searchHistory(state.query);
	renderThread({ searching: true });
}

export function showSearch(q) {
	clearTimeout(searchTimer);
	const m = TYPE_RE.exec(q);
	const type = m ? typeNamed(m[1]) : "";
	let rest = type ? q.replace(m[0], " ") : q;
	const tags = [...rest.matchAll(/(?:^|\s)#([^\s#]+)/g)].map((t) => t[1]);
	rest = rest.replace(/(?:^|\s)#[^\s#]+/g, " ");
	searchInput.value = rest.replace(/\s+/g, " ").trim();
	setSearchChips(type, tags);
	state.query = q;
	syncSearchState();
	renderThread({ searching: true });
}

export function initSearch() {
	searchInput.addEventListener("input", () => {
		pullChips();
		syncSearchState();
		clearTimeout(searchTimer);
		searchTimer = setTimeout(runSearch, 120);
	});
	searchInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			if (pullChips(true)) runSearch();
			searchInput.blur();
		}
		// Backspace at the start of the box takes the last chip off.
		if (e.key === "Backspace" && searchInput.selectionStart === 0 && searchInput.selectionEnd === 0 && popSearchChip()) {
			e.preventDefault();
			runSearch();
		}
	});
	// A tap on a chip takes it off.
	$("#search-chips").addEventListener("click", (e) => {
		const chip = e.target.closest(".search__chip");
		if (!chip) return;
		removeSearchChip(chip.dataset.chipType ? { type: true } : { tag: chip.dataset.chipTag });
		runSearch();
		searchInput.focus();
	});
	searchClear.addEventListener("click", () => {
		searchInput.value = "";
		setSearchChips("", []);
		state.query = "";
		searchHistory("");
		syncSearchState();
		renderThread({ searching: true });
		searchInput.blur();
	});
	window.addEventListener("hashchange", () => (searchHref = location.href));

	window.addEventListener("popstate", () => {
		const samePage = location.href === searchHref;
		searchHref = location.href;
		if (searchLeaving) {
			searchLeaving = false;
			// Typed again while the step was going: give the new query its own.
			if (state.query.trim()) searchHistory(state.query);
			return;
		}
		if (parseHash().path !== "home") return; // the search waits under the open page
		const q = (history.state && history.state.search) || "";
		// Coming home from another page keeps the search, unless this step has its own.
		if (q !== state.query && (samePage || q)) showSearch(q);
	});
}
