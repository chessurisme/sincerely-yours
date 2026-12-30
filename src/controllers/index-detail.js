// One Index's page: what it is on top, then its entries.
import { aboutName, cardsUnder, depthOver, depthUnder, indexesWith, isManual, liveEntries, SOFT_DEPTH } from "../models/index-rules.js";
import { changeIndex, findIndex } from "../models/indexes.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { state } from "../models/state.js";
import { findBar } from "./index-find.js";
import { placeWall, treeEl, wallEl } from "./index-tree.js";
import { go } from "./route.js";
import { openCreate } from "./index-create.js";
import { relocate } from "./index-drag.js";
import { confirmDelete, moreButton, renameIndex, togglePin } from "./index-menu.js";
import { hasMusic, isScope, paintPlaying, playIndex } from "./index-music.js";
import { changed, countWords, detailEl, el, indexById, noteById, shortDay, sprite, warnEl } from "./index-parts.js";
import { insideChoices, openInside, openPicker } from "./index-pick.js";
import { applySort, sortItems, sortWords } from "./index-sort.js";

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
	pin: (index) => togglePin(index),
	details: (index) => go(`index/${index.id}`),
	remove: (index) => confirmDelete(index),
	sortItems: (index) => sortItems(index),
	moveOut: (kind, id, from, to) => relocate(from, kind, id, to),
	sort: (index, id) => applySort(index, id),
	changed: () => changed(),
};

/** Draws one Index: what it is on top, what it points to under it. False when it's gone. */
export function drawDetail(id) {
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
	pin.addEventListener("click", () => togglePin(index));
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
