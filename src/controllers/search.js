// The search box: filtering the thread, and Back to clear a search.
import { state } from "../models/state.js";
import { searchClear, searchInput } from "../views/elements.js";
import { typeNamed } from "../models/card-types.js";
import { $ } from "../views/dom.js";
import { searchType, setSearchType, syncSearchState } from "../views/thread/search.js";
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

// "type:audio" in the box: the type goes into a chip and out of the text.
// While typing it waits for the space after the word; Enter takes it as is.
const TYPE_RE = /(?:^|\s)type:([^\s]+)(\s|$)/i;

/** The whole search: the chip's type, then the text in the box. */
function fullQuery() {
	return [searchType() && `type:${searchType()}`, searchInput.value].filter(Boolean).join(" ");
}

/** Moves a finished "type:word" from the box into the chip; true when it did. */
function pullType(final = false) {
	const m = TYPE_RE.exec(searchInput.value);
	if (!m || (!final && !m[2])) return false;
	const type = typeNamed(m[1]);
	if (!type) return false;
	searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
	setSearchType(type);
	return true;
}

function runSearch() {
	clearTimeout(searchTimer);
	state.query = fullQuery();
	searchHistory(state.query);
	renderThread();
}

export function showSearch(q) {
	clearTimeout(searchTimer);
	const m = TYPE_RE.exec(q);
	const type = m ? typeNamed(m[1]) : "";
	searchInput.value = type ? q.replace(m[0], " ").trim() : q;
	setSearchType(type);
	state.query = q;
	syncSearchState();
	renderThread();
}

export function initSearch() {
	searchInput.addEventListener("input", () => {
		pullType();
		syncSearchState();
		clearTimeout(searchTimer);
		searchTimer = setTimeout(runSearch, 120);
	});
	searchInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			if (pullType(true)) runSearch();
			searchInput.blur();
		}
		// Backspace at the start of the box takes the chip off.
		if (e.key === "Backspace" && searchType() && searchInput.selectionStart === 0 && searchInput.selectionEnd === 0) {
			e.preventDefault();
			setSearchType("");
			runSearch();
		}
	});
	$("#search-type").addEventListener("click", () => {
		setSearchType("");
		runSearch();
		searchInput.focus();
	});
	searchClear.addEventListener("click", () => {
		searchInput.value = "";
		setSearchType("");
		state.query = "";
		searchHistory("");
		syncSearchState();
		renderThread();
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
