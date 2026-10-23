// The search box: filtering the thread, and Back to clear a search.
import { state } from "../models/state.js";
import { searchClear, searchInput } from "../views/elements.js";
import { syncSearchState } from "../views/thread/search.js";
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

export function showSearch(q) {
	clearTimeout(searchTimer);
	searchInput.value = q;
	state.query = q;
	syncSearchState();
	renderThread();
}

export function initSearch() {
	searchInput.addEventListener("input", () => {
		syncSearchState();
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			state.query = searchInput.value;
			searchHistory(state.query);
			renderThread();
		}, 120);
	});
	searchInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") searchInput.blur();
	});
	searchClear.addEventListener("click", () => {
		searchInput.value = "";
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
