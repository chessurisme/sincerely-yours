// The Search pop-up, opened by the side panel's Search (loaded on the first
// tap, with its CSS: views/palette.js). The cursor is in its box at once.
// Empty, it lists what you looked at lately and a few actions; typed in, it
// finds cards (by the Cards search's own rules), Indexes and actions. Up and
// down move, Enter opens, left and right change the kind (when the box is
// empty), Tab hands the words to the Cards search, Escape closes.
import { typeIcon } from "../models/card-types.js";
import { shortName } from "../models/on-this-day.js";
import { byActivity, cardType } from "../models/note.js";
import { recentSearches, rememberSearch } from "../models/recent-searches.js";
import { notesMatching } from "../models/search.js";
import { cardsUnder, placesOf, rootIndexes, sortIndexes } from "../models/index-rules.js";
import { state } from "../models/state.js";
import { KINDS, drawList, lightRow, paletteEl, showKind } from "../views/palette.js";
import { go } from "./route.js";
import { openCardsSearch } from "./router.js";
import { searchHistory, showSearch } from "./search.js";

const CARDS_SHOWN = 8;
const INDEXES_SHOWN = 6;
const RECENT_CARDS = 5;
const RECENT_SEARCHES = 3;

let el = null;
let input = null;
let kind = "all";
let at = 0;
let rows = [];
let before = null;

const ACTIONS = [
	{ title: "New card", icon: "plus", run: () => document.getElementById("editor-open")?.click() },
	{ title: "Search in Cards", icon: "search", run: () => openCardsSearch() },
	{ title: "Home", icon: "house", run: () => go("home") },
	{ title: "Cards", icon: "playing-cards-fan", run: () => go("cards") },
	{ title: "Index", icon: "list-tree", run: () => go("index") },
	{ title: "Canvas", icon: "grip", run: () => go("canvas") },
	{ title: "Chat with Orbit", icon: "circle", run: () => go("chat") },
	{ title: "Settings", icon: "settings", run: () => go("settings") },
];

const cardRow = (n) => ({ title: shortName(n), svg: typeIcon(cardType(n) || "note", "palette__kindicon"), run: () => go(`note/${n.id}`) });

/** An Index's row: where it sits when it is inside another, and how many cards it reaches. */
const indexRow = (x) => {
	const cards = cardsUnder(state.indexes, x.id, new Set(state.notes.map((n) => n.id))).size;
	const place = placesOf(state.indexes, x.id)[0];
	return { title: x.name, icon: "list-tree", sub: [place, `${cards} ${cards === 1 ? "card" : "cards"}`].filter(Boolean).join(" · "), run: () => go(`index/${x.id}`) };
};
/** The Indexes whose name has the words typed, at any level; the ones that start with them first. */
function indexesNamed(q) {
	const words = q.toLowerCase();
	const found = sortIndexes(state.indexes).filter((x) => x.name.toLowerCase().includes(words));
	return [...found.filter((x) => x.name.toLowerCase().startsWith(words)), ...found.filter((x) => !x.name.toLowerCase().startsWith(words))];
}

/** The groups to show for what is typed and the kind in use. */
function groupsFor(typed) {
	const q = typed.trim();
	const want = (k) => kind === "all" || kind === k;
	const groups = [];
	if (!q) {
		if (kind === "all") {
			const searches = recentSearches().slice(0, RECENT_SEARCHES).map((s) => ({ title: s, icon: "search", hint: "Search", run: () => search(s) }));
			const recent = [...state.notes].sort(byActivity).slice(0, RECENT_CARDS).map(cardRow);
			groups.push({ title: "Recents", rows: [...searches, ...recent] });
		}
		if (kind === "cards") groups.push({ title: "Recent cards", rows: [...state.notes].sort(byActivity).slice(0, CARDS_SHOWN).map(cardRow) });
		if (want("indexes")) groups.push({ title: "Indexes", rows: rootIndexes(state.indexes).slice(0, INDEXES_SHOWN).map(indexRow) });
		if (want("actions")) groups.push({ title: "Actions", rows: ACTIONS.map((a) => ({ ...a, hint: a.hint })) });
		return groups;
	}
	if (want("cards")) groups.push({ title: "Cards", rows: notesMatching(state.notes, q).sort(byActivity).slice(0, CARDS_SHOWN).map(cardRow) });
	if (want("indexes")) groups.push({ title: "Indexes", rows: indexesNamed(q).slice(0, INDEXES_SHOWN).map(indexRow) });
	if (want("actions")) groups.push({ title: "Actions", rows: ACTIONS.filter((a) => a.title.toLowerCase().includes(q.toLowerCase())) });
	return groups;
}

function draw() {
	const groups = groupsFor(input.value);
	rows = groups.flatMap((g) => g.rows);
	at = Math.min(at, Math.max(0, rows.length - 1));
	drawList(groups, at);
}

function search(q) {
	closePalette(false);
	rememberSearch(q);
	showSearch(q, { words: true });
	searchHistory(q);
}

/** Runs a row; what was typed is remembered when it found something to open. */
function choose(row) {
	if (!row) return input.value.trim() ? search(input.value.trim()) : undefined;
	const typed = input.value.trim();
	closePalette(false);
	if (typed) rememberSearch(typed);
	row.run();
}

function setKind(next) {
	kind = next;
	at = 0;
	showKind(kind);
	draw();
}

export function closePalette(back = true) {
	if (!el || el.hidden) return;
	el.hidden = true;
	document.documentElement.classList.remove("palette-open");
	if (back && before?.isConnected) before.focus({ preventScroll: true });
	before = null;
}

export function openPalette() {
	before = document.activeElement;
	if (!el) {
		el = paletteEl();
		input = el.querySelector(".palette__input");
		el.addEventListener("click", (e) => {
			if (e.target.closest("[data-palette-close]")) return closePalette();
			const kindBtn = e.target.closest(".palette__kind");
			if (kindBtn) {
				setKind(kindBtn.dataset.kind);
				return input.focus();
			}
			const row = e.target.closest(".palette__row");
			if (row) choose(rows[Number(row.dataset.at)]);
		});
		el.addEventListener("pointermove", (e) => {
			const row = e.target.closest(".palette__row");
			if (row && Number(row.dataset.at) !== at) {
				at = Number(row.dataset.at);
				lightRow(at);
			}
		});
		input.addEventListener("input", () => {
			at = 0;
			draw();
		});
		el.addEventListener("keydown", (e) => {
			const ids = KINDS.map((k) => k[0]);
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				closePalette();
			} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				e.preventDefault();
				if (!rows.length) return;
				at = (at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
				lightRow(at);
			} else if (e.key === "Enter") {
				e.preventDefault();
				choose(rows[at]);
			} else if (e.key === "Tab") {
				e.preventDefault();
				if (input.value.trim()) search(input.value.trim());
				else {
					closePalette(false);
					openCardsSearch();
				}
			} else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !input.value) {
				e.preventDefault();
				setKind(ids[(ids.indexOf(kind) + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length]);
			}
		});
	}
	kind = "all";
	at = 0;
	input.value = "";
	showKind(kind);
	draw();
	el.hidden = false;
	document.documentElement.classList.add("palette-open");
	input.focus({ preventScroll: true });
}
