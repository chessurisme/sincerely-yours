// One Index's page as an accordion: its sections (Indexes inside it, as
// deep as they go) fold open to their own sections and cards. A card row is its kind's icon, its name, its short ID (a tap
// copies it) and a "···" menu; a section row folds open or shut and has its own "···". In My order the
// top rows have a grip to drag (controllers/indexes.js does the dragging).
// Drawn by controllers/indexes.js, which owns the sheets this calls back to.
import { treeEntries } from "../models/index-rules.js";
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
 * { addCards(index), newSection(index), rename(index), details(index), remove(index), pin(index), changed() }.
 */
export function treeEl(hooks, index, { grips = false } = {}) {
	const notes = new Map(state.notes.map((n) => [n.id, n]));
	const indexes = new Map(state.indexes.map((x) => [x.id, x]));
	const ctx = { notes, indexes, hooks, facts: entryFacts() };
	const ul = el("ul", "index-tree");
	ul.setAttribute("aria-label", index.name);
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
		} else out.push(leafEl(ctx.notes.get(e.id), index, depth, ctx));
	}
	return out;
}

function branchEl(index, path, depth, seen, ctx) {
	const li = el("li", "index-tree__branch");
	li.style.setProperty("--depth", depth);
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
	more.addEventListener("click", () => sectionMenu(index, path, more, ctx.hooks));
	row.append(toggle, more);
	li.append(row);
	if (isOpen) {
		const group = el("ul", "index-tree__group");
		group.setAttribute("aria-label", index.name);
		for (const node of childrenEls(index, path, depth + 1, seen, ctx)) group.append(node);
		if (!kids.length) {
			const empty = el("li", "index-tree__empty");
			empty.style.setProperty("--depth", depth + 1);
			empty.textContent = "Nothing here yet. Use ··· to add cards or a section.";
			group.append(empty);
		}
		li.append(group);
	}
	return li;
}

/**
 * A card's name in an Index row. A note on a card says where it sits:
 * "Trip to Hawaii - Card #1: Beach day", after a ⤷. A private card, while
 * private cards are hidden, is only "Private card".
 */
export function entryName(note) {
	if (isPrivate(note) && !asksForPrivate(parseQuery(state.query || ""))) return { name: "Private card", hidden: true, child: false };
	const parent = parentOf(state.notes, note);
	if (!parent) return { name: shortName(note), hidden: false, child: false };
	return { name: `${childPlace(shortName(parent), childNumber(state.notes, note))}: ${shortName(note)}`, hidden: false, child: true };
}

function leafEl(note, parent, depth, ctx) {
	const li = el("li", "index-tree__leaf");
	li.style.setProperty("--depth", depth);
	const row = el("div", "index-tree__row index-tree__row--card");
	const shown = entryName(note);
	const name = shown.name;
	const openBtn = el("button", "index-tree__card");
	openBtn.type = "button";
	openBtn.dataset.openNote = note.id;
	openBtn.innerHTML = `${shown.child ? '<span class="index-tree__child" aria-hidden="true">⤷</span>' : ""}${typeIcon(shown.hidden ? "note" : cardType(note) || "note", "icon icon--16 index-tree__kind")}<span class="index-tree__title"></span>`;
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
	more.addEventListener("click", () => cardMenu(note, parent, more, ctx.hooks));
	row.append(openBtn, id, more);
	li.append(row);
	return li;
}

/** A card's "···": take it off this Index first, then the card's own menu. */
function cardMenu(note, parent, anchor, hooks) {
	anchor.setAttribute("aria-expanded", "true");
	openPopMenu({
		items: [{ id: "index-off", label: `Take off ${parent.name}`, key: "K" }, "-", ...plainItems(cardMenuItems(note, { openIn: !isDrawer() }))],
		anchor,
		label: "Card",
		onClose: () => anchor.setAttribute("aria-expanded", "false"),
		onPick: async (action) => {
			if (action !== "index-off") return runCardAction(action, note);
			await removeFromIndex(parent.id, "note", note.id);
			hooks.changed();
			toast(`${shortName(note)} is off ${parent.name}. The card is still in your cards.`);
		},
	});
}

/** A section's "···". */
function sectionMenu(index, path, anchor, hooks) {
	anchor.setAttribute("aria-expanded", "true");
	const run = { add: hooks.addCards, section: hooks.newSection, rename: hooks.rename, pin: hooks.pin, details: hooks.details, delete: hooks.remove };
	openPopMenu({
		items: [
			{ id: "add", label: "Add cards", key: "A" },
			{ id: "section", label: "New section inside", key: "N" },
			"-",
			{ id: "rename", label: "Rename", key: "R" },
			{ id: "pin", label: index.pinnedAt ? "Unpin" : "Pin to top", key: "P" },
			{ id: "details", label: "Details", key: "I" },
			"-",
			{ id: "delete", label: "Delete", key: "D", danger: true },
		],
		anchor,
		label: index.name,
		onClose: () => anchor.setAttribute("aria-expanded", "false"),
		onPick: (action) => run[action]?.(index, path),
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
