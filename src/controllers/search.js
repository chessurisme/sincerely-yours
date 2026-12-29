// The search box: filtering the thread, and Back to clear a search.
import { state } from "../models/state.js";
import { searchClear, searchInput } from "../views/elements.js";
import { typeNamed } from "../models/card-types.js";
import { $ } from "../views/dom.js";
import { noteByShort } from "../models/space-cache.js";
import { parseSpace, SPACE_RE, VIBE_RE } from "../models/space.js";
import { shortName } from "../models/on-this-day.js";
import { filterChip, splitWords, tidySearch } from "../models/search-filters.js";
import { addSearchFilter, addSearchTag, addSearchWords, popSearchChip, removeSearchChip, searchFilters, searchPrivate, searchSpace, searchTags, searchType, searchWords, setSearchChips, setSearchPrivate, setSearchSpace, setSearchType, spaceQuery, syncSearchState } from "../views/thread/search.js";
import { renderThread } from "../views/thread/thread.js";
import { toast } from "../views/components/sheet.js";
import { report } from "../models/problems.js";
import { prepareSearch } from "../models/search.js";
import { rememberSearch } from "../models/recent-searches.js";
import { pictureColorsVersion } from "../models/picture-colors.js";
import { indexPictureColors } from "../services/picture-colors.js";
import { go, parseHash, renderRoute } from "./route.js";

let searchTimer = 0;
let searchInputAt = 0;
let commandReset = false;

// A search is a step in the browser's history, so Back clears it the way it
// leaves a page. The first query adds the step; typing more updates it in
// place, so one Back always returns to the notes as they were. Emptying the
// box (or ×) takes the step back out.
let searchLeaving = false; // our own history.back() is on its way
let searchHref = location.href; // to tell a step within home from a page change

export function searchHistory(q) {
	if (searchLeaving) return; // popstate picks this query up once the back lands
	const inSearch = !!(history.state && history.state.search);
	const step = { search: q, words: searchWords().length > 0 }; // words: its words were chips, and are again on the way back
	if (q.trim() && !inSearch) history.pushState(step, "");
	else if (q.trim()) history.replaceState({ ...history.state, ...step }, "");
	else if (inSearch) {
		searchLeaving = true;
		history.back();
	}
}

// "type:audio" and "#tag" in the box become chips and leave the text. While
// typing, a word waits for the space after it; Enter takes it as it is.
const TYPE_RE = /(?:^|\s)type:([^\s]+)(\s|$)/i;
const TAG_RE = /(?:^|\s)#([^\s#]+)(\s|$)/;
// "private", "nsfw", "hidden", "is:private" or "#private" become the private chip.
const PRIVATE_RE = /(?:^|\s)(?:is:private|#?private|nsfw|hidden)(\s|$)/i;
// "is:read", "mood:nostalgic", "has:comment"…: a word with a colon. Only one the
// search knows becomes a chip (models/search-filters.js); the rest stay words.
const FILTER_RE = /(?:^|\s)([a-z]+:[^\s:]+)(?=\s|$)/gi;

/** The whole search: the chips (Same Space, type, tags, then words), then the text in the box. Same Space's words ("space: …") go last: they run to the end. */
function fullQuery() {
	const s = searchSpace();
	const parts = [s && !s.words && spaceQuery(s), searchPrivate() && "is:private", ...searchFilters(), searchType() && `type:${searchType()}`, ...searchTags().map((t) => `#${t}`), ...searchWords(), searchInput.value];
	if (s && s.words) parts.push(spaceQuery(s));
	return parts.filter(Boolean).join(" ");
}

/** The Same Space chip for a "space:…" search, with the card's name (and the trail kept when it's the same hop). */
export function spaceChipFor(sp, trail) {
	if (!sp) return null;
	if (sp.words) return { words: sp.words };
	const n = noteByShort(sp.id);
	return { id: sp.id, images: sp.images, label: n ? shortName(n) : "", trail: trail || (searchSpace() && searchSpace().trail) || [] };
}

/** Moves finished "type:word" and "#tag" words from the box into chips, and on Enter (`final`) the plain words too; true when one moved. */
function pullChips(final = false) {
	let moved = false;
	// Written back only when it changes: setting it moves the cursor to the end.
	const tidy = tidySearch(searchInput.value, final);
	if (tidy !== searchInput.value) searchInput.value = tidy;
	// "space:3f2a9c1d" typed: the rainbow chip. "space: words" waits for Enter.
	for (let m = SPACE_RE.exec(searchInput.value); m && (final || /\s$/.test(searchInput.value)); m = SPACE_RE.exec(searchInput.value)) {
		searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
		setSearchSpace(spaceChipFor({ id: m[1].toLowerCase(), images: !!m[2] }, []));
		moved = true;
	}
	const v = final && VIBE_RE.exec(searchInput.value);
	if (v && v[1].trim()) {
		searchInput.value = searchInput.value.replace(v[0], "").trim();
		setSearchSpace({ words: v[1].trim() });
		moved = true;
	}
	for (let m = PRIVATE_RE.exec(searchInput.value); m && (final || m[1]); m = PRIVATE_RE.exec(searchInput.value)) {
		searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
		setSearchPrivate(true);
		moved = true;
	}
	for (const m of [...searchInput.value.matchAll(FILTER_RE)]) {
		const after = searchInput.value.slice(m.index + m[0].length);
		if (!final && !after) continue; // still being typed
		if (!filterChip(m[1])) continue;
		searchInput.value = searchInput.value.replace(m[0], " ").replace(/^\s+/, "");
		addSearchFilter(m[1]);
		moved = true;
	}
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
	// Last, so what's left really is plain words.
	const plain = final ? splitWords(searchInput.value) : { words: [] };
	if (plain.words.length) {
		searchInput.value = plain.rest;
		addSearchWords(plain.words);
		moved = true;
	}
	return moved;
}

// Words that open a page instead of searching: "/debug" and "/trash" as soon
// as they're typed, a plain "trash" on Enter (so a search for "trashcan" still works).
const COMMANDS = { "/debug": "debug", "/trash": "trash" };

function runCommand(enter) {
	const v = searchInput.value.trim().toLowerCase();
	const bare = !searchType() && !searchTags().length && !searchFilters().length && !searchWords().length && !searchSpace() && !searchPrivate();
	const page = bare && (COMMANDS[v] || (enter && v === "trash" ? "trash" : ""));
	if (!page) return false;
	openCommandPage(page);
	return true;
}

/** Empties the search and opens `page` in its place, so Back goes to the notes as they were. */
export function openCommandPage(page) {
	clearTimeout(searchTimer);
	searchInput.value = "";
	setSearchChips("", [], null);
	state.query = "";
	syncSearchState();
	// Opening a utility page must not lay out hundreds of cards behind it.
	commandReset = true;
	searchInput.blur();
	if (history.state && history.state.search) {
		history.replaceState(null, "", `#/${page}`);
		searchHref = location.href;
		renderRoute();
	} else go(page);
}

/** Empties the search (the box, its chips and the cards found), and takes its step out of the history. */
export function clearSearch() {
	clearTimeout(searchTimer);
	searchInput.value = "";
	setSearchChips("", [], null);
	state.query = "";
	searchHistory("");
	syncSearchState();
	renderThread({ searching: true });
	searchInput.blur();
}

/**
 * Puts an example from the search guide in the box. A `whole` one ("is:main")
 * is searched at once, as a chip; any other waits with the part to change
 * selected (`from` to `to`).
 */
export function tryExample({ text, whole = false, from = text.length, to = text.length }) {
	const before = searchInput.value.trim();
	const at = before ? before.length + 1 : 0;
	searchInput.value = `${before}${before ? " " : ""}${text}`;
	if (whole) {
		if (pullChips(true)) runSearch();
		return;
	}
	searchInput.focus();
	searchInput.setSelectionRange(at + from, at + to);
	searchInput.dispatchEvent(new Event("input"));
}

/** Runs the search as the box and its chips now say. */
export function runSearch() {
	clearTimeout(searchTimer);
	state.query = fullQuery();
	searchHistory(state.query);
	const t0 = performance.now();
	renderThread({ searching: true, inputAt: searchInputAt });
	lastSearchMs = performance.now() - t0;
	searchInputAt = 0;
}

// How long the last search took to draw. A search that takes longer than a
// key takes to type queued every key behind the one before: a word typed
// quickly froze the box for seconds. The wait after a key grows with it, so
// a word typed quickly is searched once.
let lastSearchMs = 0;
const typingWait = () => Math.min(350, Math.max(60, lastSearchMs));

/** Shows a search on Cards. `words`: it is a finished one, so its plain words are chips; without it they stay in the box to edit. */
export function showSearch(q, { trail, words = false } = {}) {
	clearTimeout(searchTimer);
	// A search shows its cards on Cards: from Home or the reader, it goes there.
	if (q.trim() && parseHash().path !== "cards") go("cards");
	const sp = parseSpace(q);
	q = tidySearch(q, true).replace(SPACE_RE, " ").replace(VIBE_RE, " ");
	let secret = false;
	for (let p = PRIVATE_RE.exec(q); p; p = PRIVATE_RE.exec(q)) {
		q = q.replace(p[0], " ");
		secret = true;
	}
	const finer = [];
	for (const f of [...q.matchAll(FILTER_RE)]) {
		if (!filterChip(f[1])) continue;
		q = q.replace(f[0], " ");
		finer.push(f[1]);
	}
	const m = TYPE_RE.exec(q);
	const type = m ? typeNamed(m[1]) : "";
	let rest = type ? q.replace(m[0], " ") : q;
	const tags = [...rest.matchAll(/(?:^|\s)#([^\s#]+)/g)].map((t) => t[1]);
	rest = rest.replace(/(?:^|\s)#[^\s#]+/g, " ");
	const plain = words ? splitWords(rest) : { words: [], rest };
	searchInput.value = plain.rest.replace(/\s+/g, " ").trim();
	setSearchChips(type, tags, spaceChipFor(sp, trail), secret, finer, plain.words);
	state.query = fullQuery();
	syncSearchState();
	renderThread({ searching: true });
}

/**
 * Opens a Same Space search ("space:…") on Cards as its own step in the
 * history: Back goes to wherever it was opened from (the card before, on a
 * hop). `replace` takes the place of the step it's opened from (the reader).
 */
export function openSpaceSearch(q, { trail = [], replace = false } = {}) {
	const url = location.pathname + location.search + "#/cards";
	const st = { search: q, trail };
	if (replace) history.replaceState(st, "", url);
	else history.pushState(st, "", url);
	searchHref = location.href;
	renderRoute();
	showSearch(q, { trail });
}

// Close matches read every word in every note. That's done once, a little at a
// time while the browser is idle, as soon as the box is used, so the first
// slip typed doesn't freeze the page.
let preparing = false;
function prepareWhenIdle() {
	if (preparing) return;
	preparing = true;
	const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8, didTimeout: false }), 16));
	const step = (deadline) => {
		if (prepareSearch(state.notes, () => deadline.timeRemaining())) preparing = false;
		else idle(step, { timeout: 1000 });
	};
	idle(step, { timeout: 1000 });
}

export function initSearch() {
	searchInput.addEventListener("focus", prepareWhenIdle);
	// Pictures' colors are read in the background (a search for "blue" finds
	// blue pictures): started by the box's first use, and a little after the
	// app opens. A search on show is run again when more colors are in.
	const readColors = () => {
		const before = pictureColorsVersion();
		indexPictureColors().then(() => {
			if (pictureColorsVersion() !== before && state.query.trim()) renderThread({ searching: true, keepScroll: true });
		});
	};
	searchInput.addEventListener("focus", readColors);
	setTimeout(readColors, 6000);
	// A search left to look at what it found is one worth offering again.
	searchInput.addEventListener("blur", () => rememberSearch(state.query));
	searchInput.addEventListener("input", () => {
		searchInputAt = performance.now();
		if (runCommand(false)) return;
		if (Object.keys(COMMANDS).some((c) => c.startsWith(searchInput.value.trim().toLowerCase())) && searchInput.value.startsWith("/")) {
			clearTimeout(searchTimer);
			return;
		}
		pullChips();
		syncSearchState();
		clearTimeout(searchTimer);
		// Leave room in the input-to-paint budget for matching and layout.
		searchTimer = setTimeout(runSearch, typingWait());
	});
	searchInput.addEventListener("keydown", (e) => {
		// An Enter that picks a word on a Japanese or Chinese keyboard isn't the search's.
		if (e.key === "Enter" && !e.isComposing) {
			if (runCommand(true)) return;
			if (pullChips(true)) {
				// The same search, now as chips: the cards on show are already right.
				if (fullQuery() === state.query) searchHistory(state.query);
				else runSearch();
			}
			rememberSearch(state.query || fullQuery());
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
		removeSearchChip("chipSpace" in chip.dataset ? { space: true } : "chipPrivate" in chip.dataset ? { secret: true } : chip.dataset.chipWord ? { word: chip.dataset.chipWord } : chip.dataset.chipFilter ? { filter: chip.dataset.chipFilter } : chip.dataset.chipType ? { type: true } : { tag: chip.dataset.chipTag });
		runSearch();
		searchInput.focus();
	});
	searchClear.addEventListener("click", clearSearch);
	$("#search-help").addEventListener("click", () => import("./search-guide.js").then((m) => m.showSearchGuide()).catch((e) => {
		report("The search guide did not open", e, { part: "Search" });
		toast("The guide could not open. Check your connection.");
	}));
	window.addEventListener("hashchange", () => {
		searchHref = location.href;
		if (commandReset && parseHash().path === "cards") {
			commandReset = false;
			showSearch((history.state && history.state.search) || "", { words: !!(history.state && history.state.words) });
		}
	});

	window.addEventListener("popstate", () => {
		const samePage = location.href === searchHref;
		searchHref = location.href;
		if (searchLeaving) {
			searchLeaving = false;
			// Typed again while the step was going: give the new query its own.
			if (state.query.trim()) searchHistory(state.query);
			return;
		}
		if (parseHash().path !== "cards") return; // the search waits under the open page
		const q = (history.state && history.state.search) || "";
		// Coming home from another page keeps the search, unless this step has its own.
		if (q !== state.query && (samePage || q)) showSearch(q, { trail: (history.state && history.state.trail) || [], words: !!(history.state && history.state.words) });
	});
}
