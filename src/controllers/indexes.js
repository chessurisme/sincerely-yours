// The Index pages' front door: opens #/index and #/index/<id>, draws the list, and
// hears the pages. The rest is in the index-*.js files beside it. Loaded on first
// use (controllers/router.js, controllers/card-actions.js) with its styles.
//
// An Index points to cards and never holds them: taking an entry off, or
// deleting an Index, never touches a card or its other Indexes.
// An idea is only an idea: one quiet line under the list, and nothing is made
// until the person says yes.
import { report } from "../models/problems.js";
import "../styles/pages/indexes.css";
import "../styles/components/index-pick.css";
import { aboutName, placesOf, rootIndexes, sortIndexes } from "../models/index-rules.js";
import { findIndex, mergeShelves, undoIndexes, waitingSuggestions } from "../models/indexes.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { isSheetOpen, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { closeFinds } from "./index-find.js";
import { toggleBranch } from "./index-tree.js";
import { pickIndexFile } from "./index-share.js";
import { go, parseHash } from "./route.js";
import { markDirty } from "./sync.js";
import { openCreate } from "./index-create.js";
import { drawDetail } from "./index-detail.js";
import { isHolding, wireDrag } from "./index-drag.js";
import { ideasLineEl } from "./index-ideas.js";
import { indexMenu, moreButton } from "./index-menu.js";
import { paintPlaying } from "./index-music.js";
import { changed, countWords, detailEl, el, FIND_FROM, listEl, onRedraw, redraw, sprite, viewButtons } from "./index-parts.js";
import { skyOfIndexes } from "./index-orbits.js";

// What the rest of the app opens from here, so it comes with the styles above.
export { openCreate } from "./index-create.js";
export { indexMenu } from "./index-menu.js";
export { chooseIndexes } from "./index-pick.js";

const findEl = $("#index-find");
const viewsEl = $("#index-views");

// List or Orbits, as this device was left. An Index keeps its own view on itself; the page of all of them has nothing to keep it on.
const VIEW_KEY = "sy-index-view";
let view = "";
const listView = () => {
	try {
		view = JSON.parse(localStorage.getItem(VIEW_KEY) || '"list"');
	} catch (_) {
		/* storage blocked: it holds until the app closes */
	}
	return view === "orbits" ? "orbits" : "list";
};
function setListView(next) {
	view = next;
	try {
		localStorage.setItem(VIEW_KEY, JSON.stringify(next));
	} catch (_) {
		/* kept above until the app closes */
	}
	if (next === "orbits") findEl.value = "";
	drawList();
	viewsEl.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

/** The router opens a page: the list, or one Index. */
export async function openIndexPage(path) {
	// Boxes live in the Index now: any box not merged yet comes in first (models/indexes.js).
	const merging = mergeShelves().then((r) => {
		if (r.made || r.joined || r.pinned) markDirty({ now: true });
		return r;
	});
	if (path === "index") {
		// Back at the list, a search in one Index is done with.
		closeFinds();
		drawList();
		if ((await merging).made || (await merging).joined || (await merging).pinned) redraw();
		return;
	}
	if (drawDetail(path.slice(6))) return;
	// An old link to a box: its Index may be the one being made now.
	await merging;
	if (parseHash().path === path && !drawDetail(path.slice(6))) go("index", { replace: true });
}

function drawList() {
	const words = findEl.value.trim().toLowerCase();
	// The top Indexes only, each one row; its sections and cards fold open on its own page.
	// Finding one by name looks at every level, and says where each sits.
	const shown = words ? sortIndexes(state.indexes).filter((x) => x.name.toLowerCase().includes(words)) : rootIndexes(state.indexes);
	const sky = !!state.indexes.length && listView() === "orbits";
	viewsEl.replaceChildren(...(state.indexes.length ? [viewButtons([["list", "list", "List"], ["orbits", "orbit", "Orbits"]], listView(), setListView, "Show Indexes as")] : []));
	findEl.parentElement.hidden = sky || (!words && state.indexes.length < FIND_FROM);
	// The sky pads and scrolls by itself, so the page under it doesn't.
	listEl.classList.toggle("index-orbits", sky);
	if (sky) return listEl.replaceChildren(skyOfIndexes());
	listEl.replaceChildren();
	if (!state.indexes.length) {
		const empty = el("div", "index-page__none");
		empty.innerHTML = sprite("list-tree", "icon icon--24");
		empty.append(el("p", "", "No Indexes yet"), el("p", "index-page__empty", "An Index is a list that points to your cards. One card can be in many."));
		listEl.append(empty);
		return;
	}
	if (!shown.length) listEl.append(el("p", "index-page__empty", "No Index has that name."));
	else {
		const ul = el("ul", "index-list");
		for (const index of shown) ul.append(listRowEl(index, words ? placesOf(state.indexes, index.id)[0] : ""));
		listEl.append(ul);
	}
	const ideas = words ? [] : waitingSuggestions();
	if (ideas.length) listEl.append(ideasLineEl(ideas, drawList));
}

/** One Index in the list: its name, what it holds (and where it sits, when found by name), and its "…". */
function listRowEl(index, place) {
	const li = el("li", "index-list__item");
	const btn = el("button", "index-list__row");
	btn.type = "button";
	btn.dataset.openIndex = index.id;
	btn.innerHTML = `<span class="index-list__icon">${sprite("list-tree")}</span><span class="index-list__text"><span class="index-list__name"></span><span class="index-list__meta"></span></span>${index.pinnedAt ? sprite("pin", "icon icon--16 index-list__pin") : ""}`;
	btn.querySelector(".index-list__name").textContent = index.name;
	const follows = index.follow && index.about ? `follows ${aboutName(index.about, state.boxes)}` : "";
	btn.querySelector(".index-list__meta").textContent = [place && `in ${place}`, countWords(index), follows].filter(Boolean).join(" · ");
	const more = moreButton(index, "index-list__more");
	li.append(btn, more);
	return li;
}

/** A tap on a card's ID copies it, ready to paste into a [[link]]. */
async function copyId(id) {
	try {
		await navigator.clipboard.writeText(id);
		haptic("tap");
		toast(`Copied ${id}`);
	} catch (e) {
		report("An Index's ID could not be copied", e, { level: "warn", part: "Copy" });
		toast("Could not copy on this browser");
	}
}

onRedraw(() => {
	const { path } = parseHash();
	if (path === "index") drawList();
	else if (path.startsWith("index/")) drawDetail(path.slice(6));
});

let wired = false;
function wire() {
	if (wired) return;
	wired = true;
	for (const root of [listEl, detailEl]) {
		root.addEventListener("click", (e) => {
			const fold = toggleBranch(e.target);
			if (fold) {
				redraw();
				// Drawn again: the same row keeps the focus.
				root.querySelector(`[data-tree-toggle="${CSS.escape(fold)}"]`)?.focus({ preventScroll: true });
				return;
			}
			const copy = e.target.closest("[data-copy-id]");
			if (copy) return copyId(copy.dataset.copyId);
			const openIdx = e.target.closest("[data-open-index]");
			if (openIdx) return go(`index/${openIdx.dataset.openIndex}`);
			const song = e.target.closest("[data-index-song]");
			if (song) return document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id: song.dataset.indexSong } }));
			const openNote = e.target.closest("[data-open-note]");
			if (openNote) return go(`note/${openNote.dataset.openNote}`);
		});
	}
	// A card in Masonry opens from the keyboard too, as on Cards.
	detailEl.addEventListener("keydown", (e) => {
		if ((e.key !== "Enter" && e.key !== " ") || !e.target.matches(".index-masonry .card[data-id]")) return;
		e.preventDefault();
		go(`note/${e.target.dataset.id}`);
	});
	wireDrag();
	// A right-click on an Index in the list, or on the page's own column, opens its menu.
	for (const root of [listEl, detailEl]) {
		root.addEventListener("contextmenu", (e) => {
			if (isHolding()) return;
			const row = e.target.closest("[data-open-index].index-list__row, .index-info");
			if (!row) return;
			const index = findIndex(row.dataset.openIndex || parseHash().path.slice(6));
			if (!index) return;
			e.preventDefault();
			indexMenu(index, { at: { x: e.clientX, y: e.clientY } });
		});
	}
	findEl.addEventListener("input", drawList);
	// The song changed, or stopped (controllers/music-player.js).
	document.addEventListener("music:changed", paintPlaying);
	// Ctrl+Z (Cmd+Z) on an Index page puts back the last sort or move.
	document.addEventListener("keydown", async (e) => {
		if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
		if (!parseHash().path.startsWith("index")) return;
		if (e.target.closest?.("input, textarea, [contenteditable]") || isSheetOpen()) return;
		e.preventDefault();
		const what = await undoIndexes();
		if (!what) return toast("Nothing to undo");
		changed();
		toast(what === "sort" ? "Sort undone" : what === "move" ? "Move undone" : `${what} undone`);
	});
	$("#index-new").addEventListener("click", () => openCreate());
	// A shared Index from another account (controllers/index-share.js).
	$("#index-import").addEventListener("click", pickIndexFile);
	// The Smart Indexer added cards, or another device's Indexes came in: the open page follows.
	window.addEventListener("sy-indexes-changed", redraw);
}
wire();
