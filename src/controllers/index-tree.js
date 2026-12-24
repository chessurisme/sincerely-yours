// One Index's page as an accordion: its sections (Indexes inside it, as
// deep as they go) fold open to their own sections and cards. A card row is its kind's icon, its name, its short ID (a tap
// copies it) and a "···" menu; a section row folds open or shut and has its own "···". In My order the
// top rows have a grip to drag (controllers/index-drag.js does the dragging).
// Drawn by controllers/index-detail.js, which says what its menus do.
import { treeEntries, wallEntries } from "../models/index-rules.js";
import { entryFacts, removeFromIndex } from "../models/indexes.js";
import { typeIcon } from "../models/card-types.js";
import { cardType } from "../models/note.js";
import { shortId } from "../models/note-links.js";
import { shortName } from "../models/on-this-day.js";
import { childNumber, childPlace, parentOf } from "../models/child-cards.js";
import { asksForPrivate, isPrivate } from "../models/private-cards.js";
import { parseQuery } from "../models/search.js";
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { toast } from "../views/components/sheet.js";
import { isDrawer } from "../views/side.js";
import { tileEl } from "../views/cards/card.js";
import { isPlayable } from "../views/reader/music.js";
import { layoutDay } from "../views/thread/masonry.js";
import { cardMenuItems, plainItems, runCardAction } from "./card-actions.js";

// Which branches are open, by their path from the top ("kyle/spiritual"), since
// one Index can sit in two places. Kept on this device only.
const OPEN_KEY = "sy-index-open";
let open = new Set();
try {
	open = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || "[]"));
} catch (_) {
	/* storage blocked: everything starts folded */
}
const keepOpen = () => {
	try {
		localStorage.setItem(OPEN_KEY, JSON.stringify([...open].slice(-500)));
	} catch (_) {
		/* it only forgets what was open */
	}
};

const sprite = (name, cls = "icon icon--16") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};

/**
 * The tree of one Index's insides, ready to put on its page: its sections and
 * cards at the top, each section folding open. `hooks` are the Index sheets:
 * { addCards(index), newSection(index), putInside(index), play(index), rename(index), details(index), remove(index), pin(index),
 * sortItems(index), sort(index, "sort:by:name"), changed() }.
 */
export function treeEl(hooks, index, { grips = false } = {}) {
	const notes = new Map(state.notes.map((n) => [n.id, n]));
	const indexes = new Map(state.indexes.map((x) => [x.id, x]));
	const ctx = { notes, indexes, hooks, facts: entryFacts() };
	const ul = el("ul", "index-tree");
	ul.setAttribute("aria-label", index.name);
	// Whose entries these are: a long press drags among them (controllers/index-drag.js).
	ul.dataset.owner = index.id;
	const top = childrenEls(index, index.id, 0, new Set([index.id]), ctx);
	const count = top.length;
	top.forEach((node, i) => {
		node.classList.add("index-tree__top");
		if (grips) {
			const name = node.querySelector(".index-tree__title, .index-tree__name")?.textContent || "this entry";
			const grip = el("button", "index-tree__grip");
			grip.type = "button";
			grip.innerHTML = sprite("grip-vertical");
			grip.dataset.grip = "";
			grip.title = "Drag to move";
			grip.setAttribute("aria-label", `Move ${name}, ${i + 1} of ${count}. Use the up and down arrows.`);
			node.querySelector(".index-tree__row").prepend(grip);
		}
		ul.append(node);
	});
	if (grips) ul.classList.add("index-tree--ordered");
	return ul;
}

/** An Index's sections and cards, each a row at `depth`. */
function childrenEls(index, path, depth, seen, ctx) {
	const out = [];
	for (const e of treeEntries(index, ctx.notes, ctx.indexes, ctx.facts)) {
		if (e.kind === "index") {
			// A loop (an Index inside itself, further down) is shown once, never followed.
			if (seen.has(e.id)) continue;
			out.push(branchEl(ctx.indexes.get(e.id), `${path}/${e.id}`, depth, new Set([...seen, e.id]), ctx));
		} else out.push(leafEl(ctx.notes.get(e.id), index, depth, ctx, path));
	}
	return out;
}

// The open wall is placed again when its width or a card's height changes. It
// waits for the next frame: placing cards inside the resize report makes the
// browser warn of a loop.
let wall = null;
let wallFrame = 0;
const wallResize = new ResizeObserver(() => {
	if (wallFrame) return;
	wallFrame = requestAnimationFrame(() => {
		wallFrame = 0;
		if (wall?.isConnected) layoutDay(wall);
	});
});

/**
 * Masonry: every card the Index reaches, in one wall placed like the ones on
 * Cards (views/thread/masonry.js). Which section or card each one sits on is
 * the list's to say. Null when there are no cards. Call placeWall once it is in the page.
 */
export function wallEl(hooks, index) {
	const notes = new Map(state.notes.map((n) => [n.id, n]));
	const entries = wallEntries(index, notes, new Map(state.indexes.map((x) => [x.id, x])), entryFacts());
	if (!entries.length) return null;
	return wallOf(hooks, index, entries.map((e) => ({ note: notes.get(e.id), owner: e.owner, path: e.path })));
}

/** A wall of these cards: `{ note, owner, path }` each. `secret`: private ones show their face (a search asked for them). */
function wallOf(hooks, index, cards, secret = false) {
	const box = el("div", "day__cards index-masonry");
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", `Cards in ${index.name}`);
	for (const c of cards) box.append(tileOf(c.note, c.owner, c.path, hooks, secret));
	return box;
}

/**
 * What a search in the Index found (models/index-search.js), as the view it is
 * in: one plain list, each row saying which section it is in, or one wall.
 * These rows don't drag: a search has no order of its own to change.
 */
export function foundEl(hooks, index, cards, secret) {
	if (index.view === "masonry") return wallOf(hooks, index, cards, secret);
	const ul = el("ul", "index-tree index-found");
	ul.setAttribute("aria-label", `Cards found in ${index.name}`);
	for (const c of cards) {
		const li = leafEl(c.note, c.owner, 0, { hooks, secret }, c.path);
		delete li.dataset.entry;
		delete li.dataset.entryId;
		if (c.owner && c.owner.id !== index.id) li.querySelector(".index-tree__title").after(el("span", "index-found__in", `in ${c.owner.name}`));
		ul.append(li);
	}
	return ul;
}

/** Places the cards of the wall just put in the page, and keeps them placed. Null lets the last one go. */
export function placeWall(box) {
	wallResize.disconnect();
	wall = box;
	if (!box) return;
	layoutDay(box);
	wallResize.observe(box);
	for (const tile of box.children) wallResize.observe(tile);
}

/** A card in Masonry: its face, like on Cards. */
function tileOf(n, parent, path, hooks, secret) {
	if (entryName(n, secret).hidden) {
		const tile = el("div", "tile index-masonry__private");
		tile.append(el("div", "card card--private incognito", "Private card"));
		return tile;
	}
	const tile = tileEl(n);
	// A right-click anywhere on it, its pictures too, opens the same menu as a row's ···.
	tile.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		cardMenu(n, parent, path, { at: { x: e.clientX, y: e.clientY } }, hooks);
	});
	tile.dataset.openNote = n.id;
	// The card a note sits on is named in the list, not here.
	tile.querySelector(".tile__on")?.remove();
	return tile;
}

function branchEl(index, path, depth, seen, ctx) {
	const li = el("li", "index-tree__branch");
	li.style.setProperty("--depth", depth);
	li.dataset.entry = "index";
	li.dataset.entryId = index.id;
	const isOpen = open.has(path);
	const row = el("div", "index-tree__row index-tree__row--section");
	const toggle = el("button", "index-tree__toggle");
	toggle.type = "button";
	toggle.setAttribute("aria-expanded", String(isOpen));
	toggle.dataset.treeToggle = path;
	const kids = treeEntries(index, ctx.notes, ctx.indexes, ctx.facts);
	toggle.innerHTML = `${sprite("chevron-right", "icon icon--16 index-tree__chevron")}<span class="index-tree__name"></span><span class="index-tree__count"></span>`;
	toggle.querySelector(".index-tree__name").textContent = index.name;
	toggle.querySelector(".index-tree__count").textContent = kids.length ? String(kids.length) : "";
	if (index.follow) toggle.title = "The Smart Indexer adds new cards here";
	const more = el("button", "index-tree__more");
	more.type = "button";
	more.innerHTML = sprite("ellipsis");
	more.setAttribute("aria-label", `More for ${index.name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.addEventListener("click", () => sectionMenu(index, path, { anchor: more }, ctx.hooks));
	row.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		sectionMenu(index, path, { at: { x: e.clientX, y: e.clientY } }, ctx.hooks);
	});
	row.append(toggle, more);
	li.append(row);
	if (isOpen) {
		const group = el("ul", "index-tree__group");
		group.setAttribute("aria-label", index.name);
		group.dataset.owner = index.id;
		for (const node of childrenEls(index, path, depth + 1, seen, ctx)) group.append(node);
		if (!kids.length) {
			const empty = el("li", "index-tree__empty");
			empty.style.setProperty("--depth", depth + 1);
			empty.textContent = "Nothing here yet.";
			const add = el("button", "index-tree__add", "Add cards");
			add.type = "button";
			add.setAttribute("aria-label", `Add cards to ${index.name}`);
			add.addEventListener("click", () => ctx.hooks.addCards(index, path));
			empty.append(" ", add);
			group.append(empty);
		}
		li.append(group);
	}
	return li;
}

/**
 * A card's name in an Index row. A note on a card says where it sits:
 * "Trip to Hawaii - Card #1: Beach day", after a ⤷. A private card, while
 * private cards are hidden, is only "Private card"; `secret` shows its name,
 * for a search in the Index that asked for it.
 */
export function entryName(note, secret = false) {
	if (!secret && isPrivate(note) && !asksForPrivate(parseQuery(state.query || ""))) return { name: "Private card", hidden: true, child: false };
	const parent = parentOf(state.notes, note);
	if (!parent) return { name: shortName(note), hidden: false, child: false };
	return { name: `${childPlace(shortName(parent), childNumber(state.notes, note))}: ${shortName(note)}`, hidden: false, child: true };
}

function leafEl(note, parent, depth, ctx, path) {
	const li = el("li", "index-tree__leaf");
	li.style.setProperty("--depth", depth);
	li.dataset.entry = "note";
	li.dataset.entryId = note.id;
	const row = el("div", "index-tree__row index-tree__row--card");
	const shown = entryName(note, ctx.secret);
	const name = shown.name;
	const openBtn = el("button", "index-tree__card");
	openBtn.type = "button";
	openBtn.dataset.openNote = note.id;
	// A song or a recording: its icon is a Play button, and it plays within this Index (controllers/index-music.js: paintPlaying).
	const song = !shown.hidden && isPlayable(note);
	openBtn.innerHTML = `${shown.child ? '<span class="index-tree__child" aria-hidden="true">⤷</span>' : ""}${song ? "" : typeIcon(shown.hidden ? "note" : cardType(note) || "note", "icon icon--16 index-tree__kind")}<span class="index-tree__title"></span>`;
	if (shown.hidden) {
		openBtn.classList.add("index-tree__card--private");
		delete openBtn.dataset.openNote;
	}
	openBtn.querySelector(".index-tree__title").textContent = name;
	// The ID is its own button: a tap copies it, ready for a [[link]].
	const id = el("button", "index-tree__id", shortId(note));
	id.type = "button";
	id.dataset.copyId = shortId(note);
	id.title = "Copy ID";
	id.setAttribute("aria-label", `Copy ID ${shortId(note)}`);
	if (shown.hidden) id.hidden = true;
	const more = el("button", "index-tree__more");
	more.type = "button";
	more.innerHTML = sprite("ellipsis");
	more.setAttribute("aria-label", `More for ${name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.addEventListener("click", () => cardMenu(note, parent, path, { anchor: more }, ctx.hooks));
	row.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		cardMenu(note, parent, path, { at: { x: e.clientX, y: e.clientY } }, ctx.hooks);
	});
	if (song) {
		const play = el("button", "index-tree__song");
		play.type = "button";
		play.dataset.indexSong = note.id;
		play.dataset.name = name;
		row.append(play);
	}
	row.append(openBtn, id, more);
	li.append(row);
	return li;
}

/** The card's own menu, with Remove in Index just over Delete: both take it away from here. */
export function withRemove(items) {
	const remove = { id: "index-off", label: "Remove in Index", key: "K", icon: "circle-x" };
	const at = items.findIndex((x) => x && x.id === "delete");
	if (at < 0) return [...items, "-", remove];
	return [...items.slice(0, at), remove, ...items.slice(at)];
}

/**
 * Where an entry in the list at `path` ("trips/europe") can move out to: the
 * Index the list's own Index sits in, on this page. Null at the page's top.
 */
function outTo(path) {
	const parts = path.split("/");
	if (parts.length < 2) return null;
	const to = state.indexes.find((x) => x.id === parts[parts.length - 2]);
	return to ? { from: parts[parts.length - 1], to } : null;
}

/** A card's "···": the card's own menu, with Remove in Index beside Delete. No `parent`: a note found on a listed card, which no Index points to. */
function cardMenu(note, parent, path, { anchor = null, at = null }, hooks) {
	anchor?.setAttribute("aria-expanded", "true");
	const out = parent && outTo(path);
	const own = cardMenuItems(note, { openIn: !isDrawer() });
	const items = parent ? withRemove(own) : own;
	if (out) items.unshift({ id: "index-out", label: `Move out to ${out.to.name}`, key: "B", icon: "arrow-up-from-line" }, "-");
	openPopMenu({
		items: plainItems(items),
		anchor,
		at,
		label: "Card",
		onClose: () => anchor?.setAttribute("aria-expanded", "false"),
		onPick: async (action) => {
			if (action === "index-out") return hooks.moveOut("note", note.id, out.from, out.to.id);
			if (action !== "index-off") return runCardAction(action, note);
			await removeFromIndex(parent.id, "note", note.id);
			hooks.changed();
			toast(`${shortName(note)} is off ${parent.name}. The card is still in your cards.`);
		},
	});
}

/** A section's "···". */
function sectionMenu(index, path, { anchor = null, at = null }, hooks) {
	anchor?.setAttribute("aria-expanded", "true");
	const run = { play: hooks.play, add: hooks.addCards, section: hooks.newSection, inside: hooks.putInside, rename: hooks.rename, pin: hooks.pin, details: hooks.details, delete: hooks.remove };
	// A section inside a section can move out a level, to sit beside its old parent.
	const out = outTo(path.split("/").slice(0, -1).join("/"));
	openPopMenu({
		items: plainItems([
			...(hooks.hasMusic(index) ? [{ id: "play", label: hooks.playing(index) ? "Stop music" : "Play music", key: "L", icon: hooks.playing(index) ? "stop" : "play" }, "-"] : []),
			{ id: "add", label: "Add cards", quick: "Add cards", key: "A", icon: "file-plus" },
			{ id: "section", label: "New section inside", key: "N", icon: "list-tree" },
			...(hooks.canPutInside(index) ? [{ id: "inside", label: "Put an Index inside…", key: "U", icon: "corner-down-right" }] : []),
			...(out ? [{ id: "out", label: `Move out to ${out.to.name}`, key: "M", icon: "arrow-up-from-line" }] : []),
			"-",
			{ id: "rename", label: "Rename", quick: "Rename", key: "R", icon: "pencil" },
			{ id: "sort", label: "Sort", key: "O", icon: "list-sort-descending", sub: hooks.sortItems(index) },
			{ id: "pin", label: index.pinnedAt ? "Unpin" : "Pin to top", quick: index.pinnedAt ? "Unpin" : "Pin", key: "P", icon: index.pinnedAt ? "pin-off" : "pin" },
			{ id: "details", label: "Details", key: "I", icon: "info" },
			"-",
			{ id: "delete", label: "Delete", quick: "Delete", key: "D", icon: "trash", danger: true },
		]),
		anchor,
		at,
		label: index.name,
		onClose: () => anchor?.setAttribute("aria-expanded", "false"),
		onPick: (action) => {
			if (action.startsWith("sort:")) return hooks.sort(index, action);
			if (action === "out") return hooks.moveOut("index", index.id, out.from, out.to.id);
			return run[action]?.(index, path);
		},
	});
}

/** A tap on a section's row folds it open or shut. Returns its path when it was one. */
export function toggleBranch(target) {
	const btn = target.closest("[data-tree-toggle]");
	if (!btn) return "";
	const path = btn.dataset.treeToggle;
	if (open.has(path)) open.delete(path);
	else open.add(path);
	keepOpen();
	return path;
}

/** Opens a branch (a new section shows where it was made). */
export function openBranch(path) {
	open.add(path);
	keepOpen();
}
