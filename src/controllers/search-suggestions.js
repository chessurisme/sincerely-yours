// The search's suggestions (views/thread/search-suggest.js). While the box is
// in use it offers the kinds of card there are and the tags, most used first,
// in one row of chips that scrolls sideways.
// What's being typed narrows them: "#…" asks for tags only, "type:…" for
// kinds only, any other word for both. A kind or tag picked becomes a chip in
// the box (views/thread/search.js). Arrow keys move between
// them, Escape closes them.
import { MOOD_GROUPS, moodExplained, MOODS } from "../config/emotions.js";
import { toolsFor } from "../config/tools.js";
import { recentSearches } from "../models/recent-searches.js";
import { COLOR_NAMES } from "../models/search-when.js";
import { shortName } from "../models/on-this-day.js";
import { devMode } from "../models/dev-mode.js";
import { cardEmotions } from "../models/feelings.js";
import { cardType } from "../models/note.js";
import { state } from "../models/state.js";
import { allTags } from "../models/tags.js";
import { searchInput, searchWrap } from "../views/elements.js";
import { showSheet } from "../views/components/sheet.js";
import { fillSuggestions, hideSuggestions, suggestPanel, typePlural } from "../views/thread/search-suggest.js";
import { addSearchTag, searchTags, searchType, searchWords, setSearchType, syncSearchState } from "../views/thread/search.js";
import { clearSearch, openCommandPage, runSearch, showSearch, searchHistory } from "./search.js";
import { go } from "./route.js";

const MAX_TAGS = 14;
const MAX_MOODS = 8;

/** The word being typed (the last one in the box), and what it asks for. */
function typing() {
	const word = /(\S*)$/.exec(searchInput.value)[1];
	if (word.startsWith("#")) return { word, mode: "tags", q: word.slice(1).toLowerCase() };
	if (/^type:/i.test(word)) return { word, mode: "types", q: word.slice(5).toLowerCase() };
	if (/^mood:/i.test(word)) return { word, mode: "moods", q: word.slice(5).toLowerCase() };
	// "on:", "color:", "is:", "in:", "from:" and "has:" each offer what can follow them.
	const op = /^(on|date|saved|when|before|after|since|until|color|colour|is|in|index|box|shelf|from|site|source|has|format):(.*)$/i.exec(word);
	if (op) return { word, mode: "op", op: op[1].toLowerCase(), q: op[2].toLowerCase() };
	return { word, mode: "both", q: word.toLowerCase() };
}

// Each card's kind, by note: working it out reads the whole note, and the
// row is filled again on every key. A note changed is a new object.
const kinds = new WeakMap();
function kindOf(n) {
	let t = kinds.get(n);
	if (t === undefined) kinds.set(n, (t = cardType(n)));
	return t;
}

/** The kinds of card the notes have, most first. */
function presentTypes() {
	const count = new Map();
	for (const n of state.notes) {
		const t = kindOf(n);
		if (t) count.set(t, (count.get(t) || 0) + 1);
	}
	return [...count.keys()].sort((a, b) => count.get(b) - count.get(a));
}

/** The feelings the notes have, most used first (one word each, as kept on the cards). */
function presentEmotions() {
	const count = new Map();
	for (const n of state.notes) for (const e of cardEmotions(n)) count.set(e, (count.get(e) || 0) + 1);
	return [...count.keys()].sort((a, b) => count.get(b) - count.get(a));
}

/**
 * The mood chips: the four colors (blue, red…) and the feelings in the notes,
 * for what's typed. Typing "mood:" shows them all; any other word shows the
 * ones that start the same way.
 */
function moodChips(mode, q) {
	if (mode === "tags" || mode === "types" || searchType()) return [];
	const colors = Object.keys(MOODS)
		.filter((c) => !q || c.startsWith(q))
		.map((c) => ({ value: `mood:${c}`, label: c[0].toUpperCase() + c.slice(1), color: c }));
	const groups = Object.keys(MOOD_GROUPS)
		.filter((g) => !q || g.startsWith(q))
		.map((g) => ({ value: `mood:${g}`, label: MOOD_GROUPS[g].label }));
	if (mode === "both" && q.length < 3) return [...colors, ...groups];
	// "pleasant" is both a feeling and a group: its chip is the group, so the feeling's own chip is left out.
	const feelings = presentEmotions()
		.filter((e) => !MOOD_GROUPS[e] && !MOODS[e])
		.filter((e) => !q || e.startsWith(q))
		.slice(0, MAX_MOODS)
		.map((e) => ({ value: `mood:${e.replace(/\s+/g, "-")}`, label: e[0].toUpperCase() + e.slice(1) }));
	return [...colors, ...groups, ...feelings];
}

// What can follow each finer filter (models/search.js: parseQuery).
const WHENS = ["today", "yesterday", "this-week", "last-week", "this-month", "last-month", "this-year", "last-year"];
const COLOR_DOT = { red: "#d0453f", orange: "#e8842c", yellow: "#e0b400", green: "#4f9d69", teal: "#2a9d8f", blue: "#3f78c8", purple: "#7a5cc4", pink: "#d86a9c", brown: "#8a5a3c", black: "#161616", white: "#f4f4f0", gray: "#8c8c8c" };
const IS_WORDS = [["done", "Done"], ["unread", "Not done yet"], ["pinned", "Pinned"], ["link", "Links"], ["mine", "Written by you"], ["untagged", "No tags"], ["unlisted", "In no Index"], ["main", "No nested cards"], ["lost", "Lost cards"]];
const FORMATS = ["pdf", "jpg", "png", "gif", "mp3", "mp4"];
const HAS_WORDS = ["comment", "highlight", "note", "bookmark", "file", "pin"];
const dashed = (name) => name.toLowerCase().replace(/\s+/g, "-");
const words = (s) => s.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/** The chips for what's typed after a filter's colon ("on:la" offers Last week, Last month…). */
function opValues(op, q) {
	const starts = (v) => !q || v.startsWith(q);
	if (["on", "date", "saved", "when", "before", "after", "since", "until"].includes(op)) return WHENS.filter(starts).map((v) => ({ fill: `${op}:${v}`, label: words(v) }));
	if (op === "color" || op === "colour") return COLOR_NAMES.filter(starts).map((v) => ({ fill: `color:${v}`, label: words(v), color: COLOR_DOT[v] }));
	if (op === "format") return FORMATS.filter(starts).map((v) => ({ fill: `format:${v}`, label: v.toUpperCase() }));
	if (op === "is") return IS_WORDS.filter(([v]) => starts(v)).map(([v, label]) => ({ fill: `is:${v}`, label }));
	if (op === "has") return HAS_WORDS.filter(starts).map((v) => ({ fill: `has:${v}`, label: `Has a ${v}` }));
	if (["in", "index", "box", "shelf"].includes(op)) return state.indexes.filter((x) => !q || dashed(x.name).includes(q)).slice(0, 10).map((x) => ({ fill: `in:${dashed(x.name)}`, label: x.name }));
	// from: the places links were saved from, most first.
	const count = new Map();
	for (const n of state.notes) {
		const s = n.article && n.article.source;
		if (s) count.set(s, (count.get(s) || 0) + 1);
	}
	return [...count.keys()]
		.sort((a, b) => count.get(b) - count.get(a))
		.filter((s) => !q || s.toLowerCase().includes(q))
		.slice(0, 10)
		.map((s) => ({ fill: `from:${s.toLowerCase().split(/\s+/)[0]}`, label: s }));
}

// The finer ways to search, offered while the box is empty: a tap starts one.
const FILTERS = [
	{ insert: "on:", label: "Date" },
	{ insert: "color:", label: "Color" },
	{ insert: "mood:", label: "Mood" },
	{ insert: "from:", label: "From" },
	{ insert: "in:", label: "Index" },
	{ insert: "is:", label: "Is…" },
	{ insert: "has:", label: "Has…" },
];

/** Cards whose name has what's typed (three letters at least), the ones that start with it first. */
function cardsNamed(q) {
	if (q.length < 3) return [];
	const found = [];
	for (const n of state.notes) {
		const name = (n.title || (n.article && n.article.title) || "").trim();
		const at = name.toLowerCase().indexOf(q);
		if (at >= 0) found.push({ id: n.id, label: shortName(n), type: kindOf(n) || "note", at });
		if (found.length > 60) break;
	}
	return found.sort((a, b) => a.at - b.at).slice(0, 4);
}

function update() {
	if (document.activeElement !== searchInput && !suggestPanel.contains(document.activeElement)) return hideSuggestions();
	const { mode, q, op } = typing();
	const used = new Set(searchTags());
	if (mode === "op") return fillSuggestions([], [], [], [], { values: opValues(op, q) });
	const types = mode === "tags" || searchType() ? [] : presentTypes().filter((t) => !q || t.startsWith(q) || typePlural(t).toLowerCase().startsWith(q));
	const tags = mode === "types" ? [] : allTags().map((t) => t.replace(/\s+/g, "-")).filter((t) => !used.has(t) && (!q || t.includes(q))).slice(0, MAX_TAGS);
	// The app's own tools: typing "canvas" offers Open Canvas, "trash" the Trash (config/tools.js).
	const v = searchInput.value.trim().toLowerCase();
	const bare = !searchType() && !used.size && !searchWords().length;
	const pages = bare && mode === "both" ? toolsFor(v, { dev: devMode() }).map((t) => (t.page === "trash" && state.trash.length ? { ...t, label: `Open Trash · ${state.trash.length}` } : t)) : [];
	// An empty box offers the searches made before, and the finer ways to search.
	const empty = !v && bare;
	fillSuggestions(types, tags, pages, moodChips(mode, q), {
		recents: empty ? recentSearches() : [],
		filters: empty ? FILTERS : [],
		cards: mode === "both" ? cardsNamed(q) : [],
	});
}

/** The box without the word being typed, when that word was only there to find a suggestion. */
function withoutTyped() {
	const { word, mode, q } = typing();
	return mode !== "both" || q || word ? searchInput.value.slice(0, searchInput.value.length - word.length) : searchInput.value;
}

/** Puts a mood in the box ("mood:blue") and searches by it. */
function applyMood(value) {
	searchInput.value = withoutTyped().replace(/\s+$/, "");
	searchInput.value += `${searchInput.value ? " " : ""}${value} `;
	syncSearchState();
	runSearch();
	searchInput.focus();
	update();
}

/** A mood chip's tap: a sheet saying what the chip means, and a Search button to use it. */
function explainMood(value) {
	const key = value.slice(5);
	const info = moodExplained(key);
	if (!info) return applyMood(value);
	showSheet({
		title: info.title,
		text: `${info.text} Search by ${info.title.toLowerCase()}?`,
		actions: [
			{ label: "Search", style: "dark", onClick: () => applyMood(value) },
			{ label: "Cancel", style: "light" },
		],
	});
}

/** A tool that does something rather than open a page (config/tools.js). */
function runTool(action) {
	hideSuggestions();
	clearSearch();
	if (action === "notepad") document.getElementById("editor-open").click();
	else if (action === "surprise") import("./surprise.js").then((m) => m.surprise(null));
}

function pick(btn) {
	if (btn.dataset.suggestPage) {
		hideSuggestions();
		openCommandPage(btn.dataset.suggestPage);
		return;
	}
	if (btn.dataset.suggestAction) return runTool(btn.dataset.suggestAction);
	// A card by name: open it.
	if (btn.dataset.suggestCard) {
		hideSuggestions();
		searchInput.blur();
		go(`note/${btn.dataset.suggestCard}`);
		return;
	}
	// A search made before: run it again.
	if (btn.dataset.suggestRecent) {
		hideSuggestions();
		showSearch(btn.dataset.suggestRecent, { words: true });
		searchHistory(state.query);
		searchInput.blur();
		return;
	}
	// A finer filter to start ("on:"): into the box, and what can follow it is offered.
	if (btn.dataset.suggestInsert) {
		searchInput.value = `${searchInput.value.replace(/\s+$/, "")}${searchInput.value.trim() ? " " : ""}${btn.dataset.suggestInsert}`;
		syncSearchState();
		searchInput.focus();
		update();
		return;
	}
	// What follows a filter ("on:last-week"): in place of the word being typed, and searched.
	if (btn.dataset.suggestFill) {
		searchInput.value = `${withoutTyped().replace(/\s+$/, "")}${withoutTyped().trim() ? " " : ""}${btn.dataset.suggestFill} `;
		syncSearchState();
		runSearch();
		searchInput.focus();
		update();
		return;
	}
	if (btn.dataset.suggestMood) {
		explainMood(btn.dataset.suggestMood);
		return;
	}
	if (btn.dataset.suggestType) {
		searchInput.value = withoutTyped().replace(/\s+$/, "");
		if (searchInput.value) searchInput.value += " ";
		setSearchType(btn.dataset.suggestType);
	} else {
		searchInput.value = withoutTyped().replace(/\s+$/, "");
		if (searchInput.value) searchInput.value += " ";
		addSearchTag(btn.dataset.suggestTag);
	}
	syncSearchState();
	runSearch();
	searchInput.focus();
	update();
}

export function initSearchSuggestions() {
	searchInput.addEventListener("focus", update);
	// After the search has turned a finished word into a chip (controllers/search.js).
	searchInput.addEventListener("input", () => setTimeout(update));
	// A chip coming or going changes what's offered.
	document.getElementById("search-chips").addEventListener("click", () => setTimeout(update));
	document.getElementById("search-clear").addEventListener("click", () => setTimeout(update));
	// The chips are one row that scrolls sideways; a mouse wheel scrolls it too.
	suggestPanel.addEventListener(
		"wheel",
		(e) => {
			if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || suggestPanel.scrollWidth <= suggestPanel.clientWidth) return;
			e.preventDefault();
			suggestPanel.scrollLeft += e.deltaY;
		},
		{ passive: false },
	);
	// A press on a chip keeps the box focused, so the panel stays while it's picked.
	suggestPanel.addEventListener("pointerdown", (e) => e.preventDefault());
	suggestPanel.addEventListener("click", (e) => {
		const btn = e.target.closest(".suggest-chip");
		if (btn) pick(btn);
	});
	searchWrap.addEventListener("focusout", (e) => {
		if (!searchWrap.contains(e.relatedTarget)) setTimeout(update);
	});
	// Down from the box goes into the chips; the arrows move along them; Escape closes them.
	searchWrap.addEventListener("keydown", (e) => {
		const chips = [...suggestPanel.querySelectorAll(".suggest-chip")];
		if (e.key === "Escape" && !suggestPanel.hidden) {
			e.stopPropagation();
			hideSuggestions();
			searchInput.focus();
			return;
		}
		if (!chips.length || suggestPanel.hidden) return;
		const i = chips.indexOf(document.activeElement);
		if (e.key === "ArrowDown" && e.target === searchInput) {
			e.preventDefault();
			chips[0].focus();
		} else if (i >= 0 && (e.key === "ArrowRight" || e.key === "ArrowDown")) {
			e.preventDefault();
			chips[Math.min(chips.length - 1, i + 1)].focus();
		} else if (i >= 0 && (e.key === "ArrowLeft" || e.key === "ArrowUp")) {
			e.preventDefault();
			if (i === 0) searchInput.focus();
			else chips[i - 1].focus();
		}
	});
}
