// The Index pages (#/index and #/index/<id>), the creation dialog, the ideas
// for new Indexes, and "Add to Index" from a card's menu. Loaded on first use
// (controllers/router.js, controllers/card-actions.js) with its styles.
//
// An Index points to cards and never holds them: taking an entry off, or
// deleting an Index, never touches a card or its other Indexes.
// An idea is only an idea: one quiet line under the list, and nothing is made
// until the person says yes.
import "../styles/pages/indexes.css";
import "../styles/components/index-pick.css";
import { placesOf, SOFT_DEPTH, SORTS, aboutName, cardsUnder, fitsAbout, readAbout, isManual, rootIndexes, sortIndexes, treeEntries, cleanIndexName, depthOver, depthUnder, indexesWith, liveEntries, MAX_INDEX_NAME, MAX_INDEX_NOTE, sortOf, tooDeep, wouldLoop } from "../models/index-rules.js";
import { addToIndex, changeIndex, createIndex, deleteIndex, dismissSuggestion, entryFacts, findIndex, followIndex, indexNotes, mergeShelves, moveInIndex, pinIndex, rememberIndexes, removeFromIndex, sortIndex, undoIndexes, waitingSuggestions } from "../models/indexes.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { pickMatches } from "../models/card-pick.js";
import { shortId } from "../models/note-links.js";
import { typeIcon } from "../models/card-types.js";
import { cardType } from "../models/note.js";
import { nowPlaying } from "../models/now-playing.js";
import { shortName } from "../models/on-this-day.js";
import { withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { hideSheet, isSheetOpen, showSheet, toast } from "../views/components/sheet.js";
import { renderPins } from "../views/pins.js";
import { $ } from "../views/dom.js";
import { isPlayable } from "../views/reader/music.js";
import { checkIndexes } from "./index-watch.js";
import { closeFinds, findBar } from "./index-find.js";
import { entryName, openBranch, placeWall, toggleBranch, treeEl, wallEl } from "./index-tree.js";
import { pickIndexFile, shareIndex } from "./index-share.js";
import { go, parseHash } from "./router.js";
import { markDirty } from "./sync.js";

const listEl = $("#index-list");
const detailEl = $("#index-detail");
const findEl = $("#index-find");
/** With more Indexes than this, the list gets a box to find one by name. */
const FIND_FROM = 8;
/** How many cards the picker lists at once; a search reaches the rest. */
const PICK_SHOWN = 40;

const sprite = (name, cls = "icon icon--16") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortDay = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
const noteById = () => new Map(state.notes.map((n) => [n.id, n]));
const indexById = () => new Map(state.indexes.map((x) => [x.id, x]));

/** What an Index holds, in words: "12 cards · 2 sections". */
function countWords(index) {
	const live = liveEntries(index, noteById(), indexById());
	// Every card it reaches, in its sections too, each once.
	const cards = cardsUnder(state.indexes, index.id, new Set(state.notes.map((n) => n.id))).size;
	const subs = live.filter((e) => e.kind === "index").length;
	return [plural(cards, "card"), ...(subs ? [plural(subs, "section")] : [])].join(" · ");
}

/** Saved, sent up on the next sync, and the open page drawn again. */
function changed() {
	markDirty({ now: true });
	redraw();
	// Pinned Indexes show in the side panel.
	renderPins();
}

function redraw() {
	const { path } = parseHash();
	if (path === "index") drawList();
	else if (path.startsWith("index/")) drawDetail(path.slice(6));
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

/** A warning with an X: closing it is the person saying they know. `onClose` takes it away (it is only taken off the page by default). */
function warnEl(cls, text, onClose) {
	const box = el("div", `index-warn ${cls}`);
	box.setAttribute("role", "note");
	box.append(el("p", "index-warn__text", text));
	const x = el("button", "index-warn__close");
	x.type = "button";
	x.innerHTML = sprite("x");
	x.setAttribute("aria-label", "Close this warning");
	x.addEventListener("click", () => (onClose ? onClose(box) : box.remove()));
	box.append(x);
	return box;
}

// Closed depth warnings, by Index, with the depth they warned of: a deeper one shows again.
const WARN_KEY = "sy-index-warn-closed";
function closedWarnings() {
	try {
		return JSON.parse(localStorage.getItem(WARN_KEY) || "{}") || {};
	} catch (_) {
		return {};
	}
}
function closeWarning(id, levels) {
	try {
		localStorage.setItem(WARN_KEY, JSON.stringify({ ...closedWarnings(), [id]: levels }));
	} catch (_) {
		/* shown again next time */
	}
}

// ---- The list --------------------------------------------------------------

function drawList() {
	const words = findEl.value.trim().toLowerCase();
	// The top Indexes only, each one row; its sections and cards fold open on its own page.
	// Finding one by name looks at every level, and says where each sits.
	const shown = words ? sortIndexes(state.indexes).filter((x) => x.name.toLowerCase().includes(words)) : rootIndexes(state.indexes);
	findEl.parentElement.hidden = !words && state.indexes.length < FIND_FROM;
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
	if (ideas.length) listEl.append(ideasLineEl(ideas));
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

/** An Index's "…", on its row and on its page. */
function moreButton(index, cls) {
	const more = el("button", cls);
	more.type = "button";
	more.innerHTML = sprite("ellipsis");
	more.setAttribute("aria-label", `More for ${index.name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.title = "More";
	more.addEventListener("click", () => indexMenu(index, { anchor: more }));
	return more;
}

/** What the tree's "···" menus do (controllers/index-tree.js). */
const treeHooks = {
	addCards: (index, path) => openPicker(index, path),
	putInside: (index, path) => openInside(index, path),
	canPutInside: (index) => insideChoices(index).length > 0,
	hasMusic: (index) => hasMusic(index),
	playing: (index) => isScope(index),
	play: (index) => playIndex(index),
	newSection: (index, path) => openCreate({ parent: index, parentPath: path }),
	rename: (index) => renameIndex(index),
	pin: async (index) => {
		await pinIndex(index.id);
		changed();
		// A section sits at the top of the Index it is in; a top Index at the top of the list.
		toast(findIndex(index.id)?.pinnedAt ? "Pinned to the top" : "Unpinned");
	},
	details: (index) => go(`index/${index.id}`),
	remove: (index) => confirmDelete(index),
	sortItems: (index) => sortItems(index),
	moveOut: (kind, id, from, to) => relocate(from, kind, id, to),
	sort: (index, id) => applySort(index, id),
	changed: () => changed(),
};

// ---- Music ------------------------------------------------------------------

const hasMusic = (index) => indexNotes(index.id).some(isPlayable);
const isScope = (index) => !!nowPlaying.id && nowPlaying.scope === index.id;
/** Plays an Index's songs, its sections' too, one after another; or stops them while they are on. */
const playIndex = (index) => document.dispatchEvent(new CustomEvent("music:queue", { detail: { index: index.id } }));

/** The row of the song that is on lights, and its button says Stop. */
function paintPlaying() {
	if (!parseHash().path.startsWith("index/")) return;
	for (const b of detailEl.querySelectorAll("[data-index-song]")) {
		const on = b.dataset.indexSong === nowPlaying.id;
		b.innerHTML = sprite(on ? "stop" : "play");
		b.setAttribute("aria-label", `${on ? "Stop" : "Play"} ${b.dataset.name}`);
		b.closest(".index-tree__row").classList.toggle("index-tree__row--playing", on);
	}
}

// ---- Ideas for new Indexes ----------------------------------------------------

/** One quiet line under the list: "3 ideas for new Indexes". The ideas themselves wait in a sheet. */
function ideasLineEl(ideas) {
	const btn = el("button", "index-ideas-line");
	btn.type = "button";
	btn.innerHTML = `${sprite("sparkles")}<span></span>`;
	btn.querySelector("span").textContent = `${plural(ideas.length, "idea")} for ${ideas.length === 1 ? "a new Index" : "new Indexes"}`;
	btn.setAttribute("aria-haspopup", "dialog");
	btn.addEventListener("click", openIdeas);
	return btn;
}

/** The ideas, a row each: Make it, change it first, or say no for good. */
function openIdeas() {
	const ul = el("ul", "index-ideas");
	const draw = () => {
		const ideas = waitingSuggestions();
		ul.replaceChildren(...ideas.map(ideaEl));
		return ideas.length;
	};
	const settled = () => {
		markDirty({ now: true });
		checkIndexes();
		drawList();
		if (!draw()) hideSheet();
		else ul.querySelector("button")?.focus({ preventScroll: true });
	};
	const ideaEl = (s) => {
		const li = el("li", "index-idea");
		const text = el("div", "index-idea__text");
		text.append(el("span", "index-idea__name", s.name), el("span", "index-idea__meta", `${plural(s.noteIds.length, "card")} tagged ${aboutName(s.about, state.boxes)}`));
		const button = (cls, label, name, run) => {
			const b = el("button", cls, label);
			b.type = "button";
			b.setAttribute("aria-label", name);
			b.addEventListener("click", run);
			return b;
		};
		const make = button("page__btn", "Make", `Make the ${s.name} Index`, async () => {
			await createIndex({ name: s.name, about: s.about, follow: true, noteIds: s.noteIds });
			haptic("success");
			settled();
			toast(`Made the ${s.name} Index`);
		});
		const edit = button("index-idea__btn", "Edit", `Edit ${s.name} first`, () => openCreate({ from: { ...s, follow: true } }));
		const no = button("index-idea__btn index-idea__no", "", `No Index for ${s.name}`, async () => {
			await dismissSuggestion(s.key);
			settled();
			toast("Okay. It won't be suggested again.");
		});
		no.innerHTML = sprite("x");
		no.title = "Don't suggest this";
		li.append(text, edit, make, no);
		return li;
	};
	draw();
	showSheet({ title: "Ideas for new Indexes", text: "Tags you use a lot. Make adds the cards now, and new ones as you save them.", content: ul, actions: [{ label: "Done", style: "dark" }] });
}

// ---- The creation dialog -------------------------------------------------

/**
 * Makes an Index once the person says so: a name, the cards it points to, and
 * whether new cards about the same topic join it on their own. `from` starts it
 * from a topic ({ name, about, noteIds, follow }: an idea, or a theme found on
 * Cards), each card ticked and free to untick; `withNotes` starts it with cards.
 */
export function openCreate({ from: suggestion = null, withNotes = [], parent = null, parentPath = "", onDone = null } = {}) {
	const wrap = el("div", "index-create");
	const nameLabel = el("label", "index-create__field");
	nameLabel.append(el("span", "index-create__label", "Name"));
	const name = el("input", "name-input index-create__name");
	Object.assign(name, { type: "text", maxLength: MAX_INDEX_NAME, autocomplete: "off", enterKeyHint: "done", placeholder: parent ? "Section name" : "Index name", value: suggestion?.name || "" });
	nameLabel.append(name);
	const noteLabel = el("label", "index-create__field");
	noteLabel.append(el("span", "index-create__label", "What it's for (optional)"));
	const note = el("textarea", "name-input index-create__note");
	Object.assign(note, { rows: 2, maxLength: MAX_INDEX_NOTE, placeholder: "A few words for later" });
	noteLabel.append(note);
	wrap.append(nameLabel, noteLabel);

	let follow = null;
	const picked = new Set(suggestion ? suggestion.noteIds : withNotes.map((n) => n.id));
	if (suggestion?.about) {
		const row = el("div", "index-create__follow");
		const words = el("span", "index-create__follow-text");
		words.append(el("strong", "", "Smart Indexer"), el("span", "", `Add new cards about ${aboutName(suggestion.about, state.boxes)} from now on. You can take any out.`));
		follow = el("button", "toggle");
		follow.type = "button";
		follow.setAttribute("role", "switch");
		follow.setAttribute("aria-checked", String(!!suggestion.follow));
		follow.setAttribute("aria-label", "Smart Indexer: add new cards from now on");
		follow.append(el("span", "toggle__knob"));
		follow.addEventListener("click", () => follow.setAttribute("aria-checked", String(follow.getAttribute("aria-checked") !== "true")));
		row.append(words, follow);
		wrap.append(row);
	}
	if (suggestion) {
		const byId = noteById();
		const count = el("p", "index-create__count");
		const paint = () => (count.textContent = `${picked.size} of ${suggestion.noteIds.length} cards picked`);
		const ul = el("ul", "index-create__cards");
		for (const id of suggestion.noteIds) {
			const n = byId.get(id);
			if (!n) continue;
			const li = el("li");
			const lab = el("label", "index-create__card");
			const box = el("input");
			box.type = "checkbox";
			box.checked = true;
			box.addEventListener("change", () => {
				if (box.checked) picked.add(id);
				else picked.delete(id);
				paint();
			});
			lab.append(box, el("span", "", shortName(n)));
			li.append(lab);
			ul.append(li);
		}
		paint();
		wrap.append(count, ul);
	}

	const submit = async () => {
		const clean = cleanIndexName(name.value);
		if (!clean) {
			toast(`Give the ${parent ? "section" : "Index"} a name first`);
			name.focus();
			return;
		}
		hideSheet(false, true);
		const index = await createIndex({ name: clean, about: suggestion?.about || null, follow: follow ? follow.getAttribute("aria-checked") === "true" : false, noteIds: (suggestion ? suggestion.noteIds : [...picked]).filter((id) => picked.has(id)) });
		const text = note.value.trim();
		if (text) await changeIndex(index.id, (x) => ({ ...x, note: text.slice(0, MAX_INDEX_NOTE) }));
		haptic("success");
		markDirty({ now: true });
		checkIndexes();
		// A section goes inside its parent and shows open where it was made; a new Index opens on its own page.
		if (parent) {
			await addToIndex(parent.id, "index", index.id);
			openBranch(parentPath);
			openBranch(`${parentPath}/${index.id}`);
			toast(`Added the ${index.name} section to ${parent.name}`);
			redraw();
		} else {
			toast(`Made the ${index.name} Index`);
			// Cards picked elsewhere stay in front; an Index made on its own opens.
			if (!withNotes.length) go(`index/${index.id}`);
		}
		onDone?.();
	};
	name.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			submit();
		}
	});
	showSheet({
		title: suggestion ? "Make this Index" : parent ? `New section in ${parent.name}` : "New Index",
		text: suggestion ? "Pick the cards it points to. They stay where they are: in their tags and other Indexes." : parent ? "A section is an Index inside another. It can hold cards and more sections." : withNotes.length ? `It starts with ${withNotes.length === 1 ? "this card" : `these ${withNotes.length} cards`}. Cards stay where they are.` : "A list that points to your cards, like a table of contents.",
		content: wrap,
		actions: [
			{ label: parent ? "Add section" : "Create Index", style: "dark", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => name.focus(), 350);
}

// ---- One Index: what it is, then its entries ------------------------------

/** Draws one Index: what it is on top, what it points to under it. False when it's gone. */
function drawDetail(id) {
	const index = findIndex(id);
	if (!index) return false;
	// Drawn again while someone types in its search (a sync, a card added): the cursor stays there.
	const typing = document.activeElement?.closest?.(".index-search") && detailEl.contains(document.activeElement) ? document.activeElement : null;
	// An accordion of its sections and cards; in My order its rows have grips to drag.
	detailEl.replaceChildren(infoEl(index), entriesTreeEl(index));
	if (typing?.isConnected) typing.focus({ preventScroll: true });
	settleEntries();
	return true;
}

/** Masonry is placed once it is in the page, where its cards have sizes to read; the song that is on lights. */
function settleEntries() {
	placeWall(detailEl.querySelector(".index-masonry"));
	paintPlaying();
}

function infoEl(index) {
	const side = el("aside", "index-info");
	side.setAttribute("aria-label", "About this Index");
	side.append(crumbsEl(index));
	const title = el("h1", "page__title index-info__title", index.name);
	title.id = "index-title";
	side.append(title);
	// One quiet line of facts under the name, instead of a table of them.
	side.append(el("p", "index-info__meta", [countWords(index), `Made ${shortDay(index.createdAt)}`, sortWords(index)].join(" · ")));
	if (index.note) side.append(el("p", "index-info__note", index.note));
	// The Smart Indexer is set in "…"; here only what it follows, while on.
	if (index.follow && index.about) side.append(el("p", "index-info__meta", `Smart Indexer: new cards tagged ${aboutName(index.about, state.boxes)} join on their own`));

	const levels = depthOver(state.indexes, index.id) + 1 + depthUnder(state.indexes, index.id);
	if (levels > SOFT_DEPTH && (closedWarnings()[index.id] || 0) < levels) side.append(warnEl("index-info__warn", `This Index sits in ${levels} levels of Indexes. Lists that deep can be hard to follow, so ${SOFT_DEPTH} levels or fewer reads best.`, (box) => {
		closeWarning(index.id, levels);
		box.remove();
	}));

	// Two icons beside the name: Pin (to the top of the Index list) and "…" for the rest.
	const tools = el("div", "index-info__tools");
	const pin = el("button", "index-info__tool index-info__icon");
	pin.type = "button";
	pin.innerHTML = sprite(index.pinnedAt ? "pin-off" : "pin");
	pin.setAttribute("aria-pressed", String(!!index.pinnedAt));
	pin.title = index.pinnedAt ? "Unpin from the top of your Indexes" : "Pin to the top of your Indexes";
	pin.setAttribute("aria-label", pin.title);
	pin.addEventListener("click", () => treeHooks.pin(index));
	tools.append(pin, moreButton(index, "index-info__tool index-info__icon"));
	side.append(tools);
	return side;
}

/** Where this Index sits: "Index › Social Media", each a way up. One in several shows a line for each. */
function crumbsEl(index) {
	const nav = el("nav", "index-crumbs");
	nav.setAttribute("aria-label", "Where this Index sits");
	const link = (label, path) => {
		const b = el("button", "index-crumbs__link", label);
		b.type = "button";
		b.addEventListener("click", () => go(path));
		return b;
	};
	const up = (x) => {
		// The way up from `x`, nearest last; a loop from old data stops where it began.
		const way = [];
		const seen = new Set([index.id]);
		for (let at = x; at && !seen.has(at.id); at = indexesWith(state.indexes, "index", at.id)[0]) {
			seen.add(at.id);
			way.unshift(at);
		}
		return way;
	};
	const parents = indexesWith(state.indexes, "index", index.id).filter((x) => x.id !== index.id);
	for (const way of parents.length ? parents.map(up) : [[]]) {
		const line = el("p", "index-crumbs__line");
		line.append(link("Index", "index"));
		for (const x of way) line.append(el("span", "index-crumbs__sep", "›"), link(x.name, `index/${x.id}`));
		nav.append(line);
	}
	for (const sep of nav.querySelectorAll(".index-crumbs__sep")) sep.setAttribute("aria-hidden", "true");
	return nav;
}

/** An Index's own menu: its "…", and a right-click on it in the list or on its page. */
export function indexMenu(index, { anchor = null, at = null } = {}) {
	anchor?.setAttribute("aria-expanded", "true");
	const music = hasMusic(index);
	openPopMenu({
		items: [
			...(music ? [{ id: "play", label: isScope(index) ? "Stop music" : "Play music", icon: isScope(index) ? "stop" : "play", key: "M" }, "-"] : []),
			{ id: "rename", label: "Rename", quick: "Rename", icon: "pencil", key: "R" },
			{ id: "note", label: index.note ? "Edit description" : "Add description", icon: "notebook-pen", key: "E" },
			{ id: "sort", label: "Sort", icon: "list-sort-descending", key: "O", sub: sortItems(index) },
			{ id: "smart", label: index.follow ? "Smart Indexer (on)…" : "Smart Indexer…", icon: "sparkles", key: "S" },
			{ id: "pin", label: index.pinnedAt ? "Unpin" : "Pin to top", quick: index.pinnedAt ? "Unpin" : "Pin", icon: index.pinnedAt ? "pin-off" : "pin", key: "P" },
			{ id: "share", label: "Share as a file…", quick: "Share", icon: "share-2", key: "F" },
			"-",
			{ id: "delete", label: "Delete Index", quick: "Delete", icon: "trash", key: "D", danger: true },
		],
		anchor,
		at,
		label: index.name,
		onClose: () => anchor?.setAttribute("aria-expanded", "false"),
		onPick: (id) => {
			if (id.startsWith("sort:")) return applySort(index, id);
			const run = { play: playIndex, rename: renameIndex, note: editNote, smart: openSmart, pin: treeHooks.pin, share: shareIndex, delete: confirmDelete }[id];
			return run?.(index);
		},
	});
}

// ---- The Smart Indexer: a tag, or a pattern over tags ------------------------

/** The tags in use that `about` reaches, most used first. */
function tagsReached(about) {
	const counts = new Map();
	for (const n of withoutPrivate(state.notes)) for (const t of n.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
	const one = { tags: [] };
	return [...counts.entries()].filter(([t]) => fitsAbout(about, { ...one, tags: [t] }, state.boxes)).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** The cards `about` reaches now, not in the Index yet. */
function cardsReached(index, about) {
	const have = new Set(index.entries.filter((e) => e.kind === "note").map((e) => e.id));
	return withoutPrivate(state.notes).filter((n) => !have.has(n.id) && fitsAbout(about, n, state.boxes));
}

function openSmart(index) {
	const wrap = el("div", "index-smart");
	const input = el("input", "name-input index-smart__input");
	Object.assign(input, { type: "text", autocomplete: "off", spellcheck: false, placeholder: "travel, or ^trip-|vacation" });
	input.value = index.about?.pattern || (index.about?.tag ? index.about.tag : "");
	input.setAttribute("aria-label", "Tag or pattern to follow");
	input.setAttribute("aria-describedby", "index-smart-help");
	const help = el("p", "index-smart__help", "A tag, or a regular expression that finds tags. Case doesn't matter.");
	help.id = "index-smart-help";
	const live = el("p", "index-smart__live");
	live.setAttribute("aria-live", "polite");
	wrap.append(input, help, live);
	let read = { error: "" };
	const paint = () => {
		read = readAbout(input.value);
		if (read.error) {
			live.textContent = input.value.trim() ? read.error : "";
			live.classList.toggle("index-smart__live--bad", !!input.value.trim());
			return;
		}
		live.classList.remove("index-smart__live--bad");
		const tags = tagsReached(read.about);
		const cards = cardsReached(index, read.about).length;
		live.textContent = tags.length ? `Finds ${plural(tags.length, "tag")}: ${tags.slice(0, 6).map((t) => `#${t}`).join(", ")}${tags.length > 6 ? ", …" : ""}. ${plural(cards, "card")} to add now.` : "No tags match yet. New ones that match will join.";
	};
	input.addEventListener("input", paint);
	const save = async () => {
		if (read.error) return input.focus();
		hideSheet();
		const about = read.about;
		const adding = cardsReached(index, about);
		rememberIndexes([index.id], "Smart Indexer");
		await followIndex(index.id, about, true);
		for (const n of adding) await addToIndex(index.id, "note", n.id);
		changed();
		checkIndexes();
		toast(adding.length ? `Smart Indexer on. Added ${plural(adding.length, "card")}.` : "Smart Indexer on");
	};
	const actions = [{ label: "Turn on", style: "dark", close: false, onClick: save }];
	if (index.follow) {
		actions.push({
			label: "Turn off",
			style: "outline",
			onClick: async () => {
				await followIndex(index.id, index.about, false);
				changed();
				toast("Smart Indexer off. The cards it added stay.");
			},
		});
	}
	actions.push({ label: "Cancel", style: "white" });
	showSheet({ title: "Smart Indexer", text: "New cards with a matching tag join this Index on their own. Cards that match now are added when you turn it on.", content: wrap, actions });
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			save();
		}
	});
	paint();
	setTimeout(() => input.focus(), 350);
}

// ---- Sorting ----------------------------------------------------------------

const SORT_NAMES = { manual: "My order", added: "Date added", modified: "Date modified", name: "Name", type: "Type" };
const DIR_NAMES = { added: ["Oldest first", "Newest first"], modified: ["Oldest first", "Newest first"], name: ["A to Z", "Z to A"], type: ["A to Z", "Z to A"] };

/** The sort in a few words, for the line under the name: "Newest first", "Name, A to Z", "My order". */
function sortWords(index) {
	const { by, dir } = sortOf(index);
	if (by === "manual") return "My order";
	const way = DIR_NAMES[by][dir === "asc" ? 0 : 1];
	return by === "added" ? way : `${SORT_NAMES[by]}, ${way}`;
}

/** The Sort ▸ menu: the orders, then which way they go (in the "…" of the Index and of each section). */
function sortItems(index) {
	const cur = sortOf(index);
	const items = [{ head: "Sort by" }, ...Object.keys(SORTS).map((k) => ({ id: `sort:by:${k}`, label: SORT_NAMES[k], checked: cur.by === k }))];
	if (cur.by !== "manual") {
		const [up, down] = DIR_NAMES[cur.by];
		items.push("-", { id: "sort:dir:asc", label: up, checked: cur.dir === "asc" }, { id: "sort:dir:desc", label: down, checked: cur.dir === "desc" });
	}
	return items;
}

async function applySort(index, id) {
	const cur = sortOf(index);
	const [, what, value] = id.split(":");
	const next = what === "by" ? { by: value, dir: value === cur.by ? cur.dir : SORTS[value] } : { by: cur.by, dir: value };
	rememberIndexes([index.id], "sort");
	await sortIndex(index.id, next);
	changed();
	if (next.by === "manual" && cur.by !== "manual") toast("My order: hold a card or section, then drag it");
}

/**
 * What Add can do, on an Index's page and in a section's "···": put cards in it,
 * start a new section, or put an Index there already is inside (only offered when one can go in).
 */
function addButton(index) {
	const add = el("button", "page__btn index-add");
	add.type = "button";
	add.innerHTML = `${sprite("plus")}Add${sprite("chevron-down", "icon icon--16 index-add__chevron")}`;
	add.setAttribute("aria-haspopup", "menu");
	add.addEventListener("click", () => {
		add.setAttribute("aria-expanded", "true");
		openPopMenu({
			items: [
				{ id: "cards", label: "Add cards", icon: "file-plus", key: "C" },
				{ id: "section", label: "New section", icon: "list-tree", key: "S" },
				...(insideChoices(index).length ? [{ id: "inside", label: "Put an Index inside…", icon: "corner-down-right", key: "I" }] : []),
			],
			anchor: add,
			label: `Add to ${index.name}`,
			onClose: () => add.setAttribute("aria-expanded", "false"),
			onPick: (id) => (id === "cards" ? openPicker(index, index.id) : id === "section" ? openCreate({ parent: index, parentPath: index.id }) : id === "inside" ? openInside(index, index.id) : null),
		});
	});
	return add;
}

/** What the Index holds: an accordion of its sections and cards, or in Masonry every card in one wall (controllers/index-tree.js). */
function entriesTreeEl(index) {
	const main = el("section", "index-entries");
	main.setAttribute("aria-labelledby", "index-entries-title");
	const head = el("div", "index-entries__head");
	const h = el("h2", "sr-only", "What's in it");
	h.id = "index-entries-title";
	const tools = el("div", "index-entries__tools");
	tools.append(addButton(index));
	// Search first, taking the room there is, then the views, then Add at the far right.
	head.append(h, viewSwitch(index), tools);
	main.append(head);
	if (!cardsUnder(state.indexes, index.id, new Set(state.notes.map((n) => n.id))).size) {
		main.append(entriesEl(index));
		return main;
	}
	// The search in this Index: with nothing asked, its entries as they are.
	const body = el("div", "index-entries__body");
	const find = findBar(index, {
		hooks: treeHooks,
		show: (found) => {
			body.replaceChildren(found || entriesEl(index));
			settleEntries();
		},
	});
	h.after(find.box);
	body.append(find.found || entriesEl(index));
	main.append(find.chips, find.status, body);
	return main;
}

/** The entries themselves, as a list or a wall, or a line saying there are none. */
function entriesEl(index) {
	if (!liveEntries(index, noteById(), indexById()).length) {
		return el("p", "index-page__empty", "Nothing here yet. Use Add to put cards in, or to start a section.");
	}
	if (index.view === "masonry") return wallEl(treeHooks, index) || el("p", "index-page__empty", "No cards here yet. Its sections show in List.");
	return treeEl(treeHooks, index, { grips: isManual(index) });
}

/** List (the default) or Masonry, kept on the Index. */
function viewSwitch(index) {
	const group = el("div", "index-view");
	group.setAttribute("role", "group");
	group.setAttribute("aria-label", "Show entries as");
	for (const [view, icon, label] of [["list", "list", "List"], ["masonry", "layout-dashboard", "Masonry"]]) {
		const b = el("button", "index-view__btn");
		b.type = "button";
		b.innerHTML = sprite(icon);
		b.title = label;
		b.setAttribute("aria-label", label);
		const on = (index.view || "list") === view;
		b.setAttribute("aria-pressed", String(on));
		b.addEventListener("click", async () => {
			if (on) return;
			await changeIndex(index.id, (x) => {
				const { view: _v, ...rest } = x;
				return view === "masonry" ? { ...rest, view: "masonry" } : rest;
			});
			changed();
		});
		group.append(b);
	}
	return group;
}

function renameIndex(index) {
	askText({
		title: "Rename Index",
		value: index.name,
		max: MAX_INDEX_NAME,
		label: "Index name",
		save: "Rename",
		onSave: async (v) => {
			const name = cleanIndexName(v);
			if (!name) return;
			await changeIndex(index.id, (x) => ({ ...x, name }));
			changed();
		},
	});
}

function editNote(index) {
	askText({
		title: index.note ? "Edit description" : "Add a description",
		value: index.note || "",
		max: MAX_INDEX_NOTE,
		label: "Description: what this Index is for",
		save: "Save",
		multiline: true,
		onSave: async (v) => {
			const text = v.trim().slice(0, MAX_INDEX_NOTE);
			await changeIndex(index.id, (x) => {
				const { note: _n, ...rest } = x;
				return text ? { ...rest, note: text } : rest;
			});
			changed();
		},
	});
}

function askText({ title, value, max, label, save, multiline = false, onSave }) {
	const input = el(multiline ? "textarea" : "input", "name-input index-create__name");
	if (!multiline) input.type = "text";
	else input.rows = 3;
	input.maxLength = max;
	input.value = value;
	input.setAttribute("aria-label", label);
	const submit = async () => {
		hideSheet(false, true);
		await onSave(input.value);
	};
	if (!multiline)
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				submit();
			}
		});
	showSheet({ title, content: input, actions: [{ label: save, style: "dark", close: false, onClick: submit }, { label: "Cancel", style: "white" }] });
	setTimeout(() => input.focus(), 350);
}

/**
 * An empty Index goes with one tap on Delete; one that points to anything asks
 * for its name to be typed first.
 */
function confirmDelete(index) {
	const remove = async () => {
		await deleteIndex(index.id);
		markDirty({ now: true });
		checkIndexes();
		toast(live.length ? "Index deleted. Your cards are all still here." : "Index deleted");
		const { path } = parseHash();
		if (path === `index/${index.id}`) go("index", { replace: true });
		else redraw();
	};
	const live = liveEntries(index, noteById(), indexById());
	if (!live.length) {
		showSheet({
			title: "Delete empty Index?",
			text: `Delete “${index.name}”? Nothing is in it.`,
			actions: [
				{ label: "Delete Index", style: "outline-danger", onClick: remove },
				{ label: "Cancel", style: "white" },
			],
		});
		return;
	}
	// Typing the name first keeps an Index from going by a slip of the finger.
	const wrap = el("div", "ask-name");
	const input = el("input", "name-input ask-name__input ask-name__input--danger");
	Object.assign(input, { type: "text", placeholder: index.name, autocomplete: "off", spellcheck: false });
	input.setAttribute("aria-label", `Type ${index.name} to delete it`);
	wrap.append(input);
	const matches = () => cleanIndexName(input.value).toLowerCase() === index.name.toLowerCase();
	const submit = async () => {
		if (!matches()) {
			input.focus();
			return;
		}
		hideSheet();
		await remove();
	};
	showSheet({
		tone: "danger",
		title: "Delete Index",
		text: `“${index.name}” has ${countWords(index)}. Only the Index goes: its cards and sections all stay. Type its name to delete it.`,
		content: wrap,
		actions: [
			{ label: "Delete Index", style: "ghost", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	const btn = wrap.parentElement.querySelector(".sheet__actions .btn");
	btn.disabled = true;
	input.addEventListener("input", () => (btn.disabled = !matches()));
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			submit();
		}
	});
	setTimeout(() => input.focus(), 350);
}

// ---- Adding things: from the Index, and from a card -------------------------

/** Every Index under `index` (its sections, and theirs), without itself. */
function sectionsUnder(index) {
	const byId = indexById();
	const out = new Map();
	const walk = (x) => {
		for (const e of x.entries) {
			const sub = e.kind === "index" && byId.get(e.id);
			if (!sub || out.has(sub.id) || sub.id === index.id) continue;
			out.set(sub.id, sub);
			walk(sub);
		}
	};
	walk(index);
	return [...out.values()];
}

/** A row to tap in a picking list, ticked while `on` ("mixed" when only some of the cards are in). */
function pickRow({ id, icon, label, sub = "", code = "", on }) {
	const li = el("li");
	const b = el("button", "row pick__row index-pick__row");
	b.type = "button";
	b.dataset.pick = id;
	b.setAttribute("aria-pressed", String(on));
	b.innerHTML = `${icon}<span class="row__label"></span>${sprite("check", "icon icon--16 pick__check")}`;
	b.querySelector(".row__label").textContent = label;
	if (code) b.querySelector(".row__label").after(el("span", "index-pick__id", code));
	if (sub) b.querySelector(".row__label").after(el("span", "index-pick__sub", sub));
	li.append(b);
	return li;
}

/** Draws the list again, keeping its scroll and the focus on the row just tapped. */
function redrawPick(ul, draw, id) {
	const top = ul.scrollTop;
	draw();
	ul.scrollTop = top;
	ul.querySelector(`[data-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

/**
 * Add cards: your cards and nothing else, newest first, ticked where they are in
 * this Index already. A card in one of its sections says which one.
 */
function openPicker(index, path = "") {
	const wrap = el("div", "index-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Search by name, tag or ID", autocomplete: "off" });
	input.setAttribute("aria-label", "Search your cards");
	const ul = el("ul", "rows index-pick__list");
	const more = el("p", "index-pick__more");
	wrap.append(input, ul, more);
	// Newest first, once: a card tapped stays where it is in the list.
	const notes = [...withoutPrivate(state.notes)].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	const draw = () => {
		const cur = findIndex(index.id);
		if (!cur) return;
		const has = new Set(cur.entries.filter((e) => e.kind === "note").map((e) => e.id));
		const inside = new Map();
		for (const s of sectionsUnder(cur)) for (const e of s.entries) if (e.kind === "note" && !inside.has(e.id)) inside.set(e.id, s.name);
		const found = notes.filter((n) => pickMatches(n, input.value));
		ul.replaceChildren(...found.slice(0, PICK_SHOWN).map((n) => {
			const shown = entryName(n);
			return pickRow({ id: n.id, icon: typeIcon(cardType(n) || "note", "icon icon--16"), label: `${shown.child ? "⤷ " : ""}${shown.name}`, sub: !has.has(n.id) && inside.has(n.id) ? `in ${inside.get(n.id)}` : "", code: shortId(n), on: has.has(n.id) });
		}));
		if (!found.length) ul.append(el("li", "index-page__empty", input.value.trim() ? "No card found." : "You have no cards yet."));
		more.textContent = found.length > PICK_SHOWN ? "Search to find older cards." : "";
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		if (!b) return;
		const id = b.dataset.pick;
		await (b.getAttribute("aria-pressed") === "true" ? removeFromIndex(index.id, "note", id) : addToIndex(index.id, "note", id));
		markDirty({ now: true });
		redrawPick(ul, draw, id);
	});
	draw();
	if (path) openBranch(path);
	showSheet({ title: `Add cards to ${index.name}`, text: "Tap a card to add it or take it off.", content: wrap, className: "sheet--pick", actions: [{ label: "Done", style: "dark" }] });
	document.addEventListener("sheet:closed", () => redraw(), { once: true });
	setTimeout(() => input.focus(), 350);
}

/** The Indexes that can go inside this one: only ones that sit in no other Index, and never one that would make a loop. */
const insideChoices = (index) => rootIndexes(state.indexes).filter((x) => x.id !== index.id && !wouldLoop(state.indexes, index.id, x.id));

/** Put an Index inside: the free ones, ticked once they are in, so a slip is one tap to undo. */
function openInside(index, path = "") {
	const wrap = el("div", "index-pick");
	const ul = el("ul", "rows index-pick__list");
	// The X only hides it: the next deep add shows it again.
	const warn = warnEl("index-pick__warn", "", (box) => (box.hidden = true));
	warn.hidden = true;
	wrap.append(warn, ul);
	const choices = insideChoices(index);
	const draw = () => {
		const cur = findIndex(index.id);
		if (!cur) return;
		const has = new Set(cur.entries.filter((e) => e.kind === "index").map((e) => e.id));
		ul.replaceChildren(...choices.filter((x) => findIndex(x.id)).map((x) => pickRow({ id: x.id, icon: sprite("list-tree"), label: x.name, sub: countWords(x), on: has.has(x.id) })));
	};
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		if (!b) return;
		const id = b.dataset.pick;
		if (b.getAttribute("aria-pressed") === "true") await removeFromIndex(index.id, "index", id);
		else {
			if (tooDeep(state.indexes, index.id, id)) {
				warn.hidden = false;
				warn.firstChild.textContent = `Added. That makes more than ${SOFT_DEPTH} levels of Indexes, which can be hard to read.`;
			}
			await addToIndex(index.id, "index", id);
		}
		markDirty({ now: true });
		redrawPick(ul, draw, id);
	});
	draw();
	if (path) openBranch(path);
	showSheet({ title: `Put an Index inside ${index.name}`, text: "It becomes a section here, with all its cards. Indexes already inside another one aren't listed.", content: wrap, className: "sheet--pick", actions: [{ label: "Done", style: "dark" }] });
	document.addEventListener("sheet:closed", () => { redraw(); renderPins(); }, { once: true });
}

/**
 * "Add to Index" for one card or many: every Index, ticked where they all are,
 * and where each one sits, so two of the same name can be told apart.
 */
export function chooseIndexes(notes, { onDone = null } = {}) {
	const ids = notes.map((n) => n.id);
	const wrap = el("div", "index-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Find an Index", autocomplete: "off" });
	input.setAttribute("aria-label", "Find an Index");
	input.hidden = state.indexes.length < FIND_FROM;
	const ul = el("ul", "rows index-pick__list");
	wrap.append(input, ul);
	const listed = (x) => ids.filter((id) => x.entries.some((e) => e.kind === "note" && e.id === id));
	const draw = () => {
		const q = input.value.trim().toLowerCase();
		ul.replaceChildren(...sortIndexes(state.indexes).filter((x) => !q || x.name.toLowerCase().includes(q)).map((x) => {
			const n = listed(x).length;
			const place = placesOf(state.indexes, x.id)[0];
			return pickRow({ id: x.id, icon: sprite("list-tree"), label: x.name, sub: place ? `in ${place}` : "", on: n === ids.length ? true : n ? "mixed" : false });
		}));
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		const x = b && findIndex(b.dataset.pick);
		if (!x) return;
		const on = b.getAttribute("aria-pressed") === "true";
		const have = new Set(listed(x));
		// Last first, so the cards keep the order they were given in.
		for (const id of on ? ids : ids.filter((i) => !have.has(i)).reverse()) await (on ? removeFromIndex(x.id, "note", id) : addToIndex(x.id, "note", id));
		changed();
		redrawPick(ul, draw, x.id);
		const what = ids.length > 1 ? `${plural(ids.length, "card")} ` : "";
		toast(on ? `${what ? `${what}taken` : "Taken"} off ${x.name}` : `${what ? `${what}added` : "Added"} to ${x.name}`);
	});
	draw();
	let making = false;
	showSheet({
		title: ids.length > 1 ? `Add ${ids.length} cards to an Index` : "Add to Index",
		text: state.indexes.length ? "A card can be in many Indexes." : "You have no Indexes yet. Make one to start.",
		content: wrap,
		className: "sheet--pick",
		actions: [
			{ label: "New Index", style: "outline", onClick: () => { making = true; openCreate({ withNotes: notes, onDone }); } },
			{ label: "Done", style: "dark", onClick: () => { if (!making) onDone?.(); } },
		],
	});
}

// ---- Wiring: opening, and moving by hand ------------------------------------
//
// Hold a card or a section (or grab a grip in My order) and drag it: a copy
// follows the pointer. Dropped on another entry of the same list, it takes
// that place, and the list turns to My order if it was sorted. Dropped on the
// middle of a section's row, it moves into that section.

const HOLD_MS = 450;
let press = null;
let drag = null;
let swallowClick = false;

/** Where the pointer is over: { el, how: "before" | "after" | "into" }, or null. */
function dropAt(x, y) {
	const hit = document.elementFromPoint(x, y);
	const target = hit?.closest("[data-entry-id]");
	if (!target || !detailEl.contains(target) || target === drag.item || drag.item.contains(target)) return null;
	const same = target.closest("[data-owner]") === drag.list;
	const row = target.matches(".index-tree__branch") ? target.querySelector(".index-tree__row") : target;
	const box = row.getBoundingClientRect();
	const at = (y - box.top) / box.height;
	if (target.dataset.entry === "index" && row.contains(hit)) {
		if (at > 0.25 && at < 0.75) return { el: target, how: "into" };
	}
	return { el: target, how: at < 0.5 ? "before" : "after", other: !same };
}

function paintDrop(next) {
	const was = drag.drop;
	if (was?.el === next?.el && was?.how === next?.how) return;
	was?.el.classList.remove("index-drop--before", "index-drop--after", "index-drop--into");
	if (next) next.el.classList.add(`index-drop--${next.how}`);
	drag.drop = next;
}

function beginDrag(e, item) {
	const list = item.closest("[data-owner]");
	if (!list) return;
	const box = item.getBoundingClientRect();
	const ghost = item.cloneNode(true);
	ghost.classList.add("index-ghost");
	ghost.removeAttribute("data-entry-id");
	Object.assign(ghost.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` });
	ghost.setAttribute("aria-hidden", "true");
	document.body.append(ghost);
	item.classList.add("index-dragging");
	drag = { item, list, ghost, dx: e.clientX - box.left, dy: e.clientY - box.top, drop: null, pointer: e.pointerId };
	haptic("press");
}

function moveGhost(e) {
	drag.ghost.style.translate = `${e.clientX - drag.dx - parseFloat(drag.ghost.style.left)}px ${e.clientY - drag.dy - parseFloat(drag.ghost.style.top)}px`;
	paintDrop(dropAt(e.clientX, e.clientY));
}

async function finishDrag(cancel) {
	const { item, list, ghost, drop } = drag;
	paintDrop(null);
	drag = null;
	ghost.remove();
	item.classList.remove("index-dragging");
	swallowClick = true;
	setTimeout(() => (swallowClick = false), 0);
	if (cancel || !drop) return;
	const owner = list.dataset.owner;
	const kind = item.dataset.entry;
	const id = item.dataset.entryId;
	if (drop.how === "into") return moveInto(owner, kind, id, drop.el.dataset.entryId);
	const entriesOf = (ul) => [...ul.querySelectorAll("[data-entry-id]")].filter((x) => x.closest("[data-owner]") === ul);
	if (drop.other) {
		// Into another list, at that place: out of a section, or into one.
		const there = drop.el.closest("[data-owner]");
		const to = entriesOf(there).indexOf(drop.el) + (drop.how === "after" ? 1 : 0);
		return relocate(owner, kind, id, there.dataset.owner, to);
	}
	const items = entriesOf(list);
	const from = items.indexOf(item);
	let to = items.indexOf(drop.el) + (drop.how === "after" ? 1 : 0);
	if (to > from) to--;
	if (from < 0 || to === from) return;
	const index = findIndex(owner);
	if (!index) return;
	rememberIndexes([owner], "move");
	if (!isManual(index)) {
		// Moved by hand: the list keeps the order it showed, then this move.
		await sortIndex(owner, { by: "manual", dir: "asc" });
		toast("Now in My order. Ctrl+Z puts it back.");
	}
	await moveLive(owner, from, to);
}

/**
 * Moves an entry from Index `from` to Index `to`, at place `at` among what
 * `to` shows (left where it lands when `at` is null). A place turns `to` to My order.
 */
async function relocate(from, kind, id, to, at = null) {
	if (from === to) return;
	const target = findIndex(to);
	if (!target) return;
	if (kind === "index" && (id === to || wouldLoop(state.indexes, to, id))) return toast("A section can't go inside itself");
	rememberIndexes([from, to], "move");
	if (at !== null && !isManual(target)) await sortIndex(to, { by: "manual", dir: "asc" });
	await addToIndex(to, kind, id);
	await removeFromIndex(from, kind, id);
	// Added first in the list; then to its place.
	if (at !== null && at > 0) await moveLive(to, 0, at);
	else changed();
	toast(`Moved to ${target.name}. Ctrl+Z puts it back.`);
}

/** Moves an entry from one Index into a section (another Index). */
async function moveInto(owner, kind, id, sectionId) {
	const section = findIndex(sectionId);
	if (!section || sectionId === owner) return;
	if (kind === "index" && (id === sectionId || wouldLoop(state.indexes, sectionId, id))) return toast("A section can't go inside itself");
	rememberIndexes([owner, sectionId], "move");
	await addToIndex(sectionId, kind, id);
	await removeFromIndex(owner, kind, id);
	changed();
	toast(`Moved into ${section.name}`);
}

/** Moves among the entries shown (a gone card is left where it is in the stored list). */
async function moveLive(id, from, to) {
	const index = findIndex(id);
	if (!index) return;
	// The order shown: pinned sections lead it.
	const live = treeEntries(index, noteById(), indexById(), entryFacts());
	const at = (i) => index.entries.indexOf(live[i]);
	await moveInIndex(id, at(from), at(to));
	changed();
}

function pointerDown(e) {
	if (e.button > 0 || drag) return;
	const grip = e.target.closest("[data-grip]");
	const item = e.target.closest("[data-entry-id]");
	if (!item || !detailEl.contains(item)) return;
	if (grip) {
		// A grip moves at once (My order, a mouse or a finger).
		e.preventDefault();
		beginDrag(e, item);
		return;
	}
	// Anything else waits for a held press; its "···" and ID buttons stay buttons.
	if (e.target.closest(".index-tree__more, .index-tree__id, .index-tree__song")) return;
	const start = { x: e.clientX, y: e.clientY };
	press = { item, start, pointer: e.pointerId, timer: setTimeout(() => {
		if (!press) return;
		press = null;
		beginDrag({ clientX: start.x, clientY: start.y, pointerId: e.pointerId }, item);
	}, HOLD_MS) };
}

function pointerMove(e) {
	if (press && Math.hypot(e.clientX - press.start.x, e.clientY - press.start.y) > 8) {
		clearTimeout(press.timer);
		press = null;
	}
	if (drag) moveGhost(e);
}

function pointerUp(e, cancel = false) {
	if (press) {
		clearTimeout(press.timer);
		press = null;
	}
	if (drag) finishDrag(cancel || e.type === "pointercancel");
}

/** A tap on a card's ID copies it, ready to paste into a [[link]]. */
async function copyId(id) {
	try {
		await navigator.clipboard.writeText(id);
		haptic("tap");
		toast(`Copied ${id}`);
	} catch (_) {
		toast("Could not copy on this browser");
	}
}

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
	detailEl.addEventListener("pointerdown", pointerDown);
	document.addEventListener("pointermove", pointerMove);
	document.addEventListener("pointerup", (e) => pointerUp(e));
	document.addEventListener("pointercancel", (e) => pointerUp(e, true));
	// Held, a finger drags instead of scrolling the page; Escape puts it back.
	document.addEventListener("touchmove", (e) => drag && e.cancelable && e.preventDefault(), { passive: false });
	document.addEventListener("keydown", (e) => e.key === "Escape" && drag && finishDrag(true));
	detailEl.addEventListener("contextmenu", (e) => (press || drag) && e.preventDefault());
	detailEl.addEventListener("click", (e) => {
		if (!swallowClick) return;
		e.preventDefault();
		e.stopImmediatePropagation();
	}, true);
	detailEl.addEventListener("keydown", async (e) => {
		const grip = e.target.closest("[data-grip]");
		if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
		e.preventDefault();
		const grips = [...detailEl.querySelectorAll("[data-grip]")];
		const from = grips.indexOf(grip);
		const to = from + (e.key === "ArrowUp" ? -1 : 1);
		if (to < 0 || to >= grips.length) return;
		await moveLive(parseHash().path.slice(6), from, to);
		detailEl.querySelectorAll("[data-grip]")[to]?.focus({ preventScroll: true });
	});
	// A right-click on an Index in the list, or on the page's own column, opens its menu.
	for (const root of [listEl, detailEl]) {
		root.addEventListener("contextmenu", (e) => {
			if (press || drag) return;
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
