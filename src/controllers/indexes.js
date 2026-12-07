// The Index pages (#/index and #/index/<id>), the creation dialog, the
// suggestions, and "Add to Index" from a card's menu. Loaded on first use
// (controllers/router.js, controllers/card-actions.js) with its styles.
//
// An Index points to cards and never holds them: taking an entry off, or
// deleting an Index, never touches a card, its boxes or its other Indexes.
// A suggestion is only a suggestion: nothing is made until the person says yes.
import "../styles/pages/indexes.css";
import { SOFT_DEPTH, aboutName, orderedEntries, rootIndexes, cleanIndexName, depthOver, depthUnder, indexesWith, liveEntries, MAX_INDEX_NAME, MAX_INDEX_NOTE, tooDeep, wouldLoop } from "../models/index-rules.js";
import { JOINED_KEY, addToIndex, changeIndex, createIndex, deleteIndex, dismissSuggestion, findIndex, mergeShelves, moveInIndex, pinIndex, removeFromIndex, waitingSuggestions } from "../models/indexes.js";
import { typeIcon } from "../models/card-types.js";
import { cardType } from "../models/note.js";
import { shortName } from "../models/on-this-day.js";
import { withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { checkIndexes } from "./index-watch.js";
import { entryName, openBranch, toggleBranch, treeEl } from "./index-tree.js";
import { tileEl } from "../views/cards/card.js";
import { go, parseHash } from "./router.js";
import { markDirty } from "./sync.js";

const listEl = $("#index-list");
const detailEl = $("#index-detail");
const SHOWN_SUGGESTIONS = 3;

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

/** What an Index holds, in words: "12 cards, 2 Indexes". */
function countWords(index) {
	const live = liveEntries(index, noteById(), indexById());
	const cards = live.filter((e) => e.kind === "note").length;
	const subs = live.length - cards;
	return [plural(cards, "card"), ...(subs ? [plural(subs, "Index", "Indexes")] : [])].join(", ");
}

/** Saved, sent up on the next sync, and the open page drawn again. */
function changed() {
	markDirty({ now: true });
	redraw();
}

function redraw() {
	const { path } = parseHash();
	if (path === "index") drawList();
	else if (path.startsWith("index/")) drawDetail(path.slice(6));
}

/** The router opens a page: the list, or one Index. */
export async function openIndexPage(path) {
	// Shelves live in the Index now: any box not merged yet comes in first (models/indexes.js).
	const merging = mergeShelves().then((r) => {
		if (r.made || r.joined) markDirty({ now: true });
		return r;
	});
	if (path === "index") {
		drawList();
		if ((await merging).made || (await merging).joined) redraw();
		return;
	}
	if (drawDetail(path.slice(6))) return;
	// An old link to a box: its Index may be the one being made now.
	await merging;
	if (parseHash().path === path && !drawDetail(path.slice(6))) go("index", { replace: true });
}

/** "3 shelves were joined with Index entries.", once, until it's read. */
function joinedNoteEl() {
	let count = 0;
	try {
		count = Number(localStorage.getItem(JOINED_KEY) || 0);
	} catch (_) {
		return null;
	}
	if (!count) return null;
	const note = el("div", "index-joined");
	note.setAttribute("role", "status");
	note.append(el("p", "index-joined__text", `${plural(count, "shelf", "shelves")} ${count === 1 ? "was" : "were"} joined with Index entries of the same name.`));
	const ok = el("button", "shelf__new", "Got it");
	ok.type = "button";
	ok.addEventListener("click", () => {
		try {
			localStorage.removeItem(JOINED_KEY);
		} catch (_) {
			/* shown again next time */
		}
		note.remove();
	});
	note.append(ok);
	return note;
}

// ---- The list --------------------------------------------------------------

function drawList() {
	listEl.replaceChildren();
	const joined = joinedNoteEl();
	if (joined) listEl.append(joined);
	const suggestions = waitingSuggestions();
	if (suggestions.length) listEl.append(suggestionsEl(suggestions));
	listEl.append(el("h2", "index-page__label", "Your Indexes"));
	if (!state.indexes.length) {
		const empty = el("p", "index-page__empty", "No Indexes yet. Make one with New Index. Once you have one, the app suggests others like it. An Index only points to cards, so a card can be in many.");
		listEl.append(empty);
		return;
	}
	// The top Indexes only, each one row; its sections and cards fold open on its own page.
	const ul = el("ul", "index-list");
	for (const index of rootIndexes(state.indexes)) {
		const li = el("li");
		const btn = el("button", "index-list__row");
		btn.type = "button";
		btn.dataset.openIndex = index.id;
		btn.innerHTML = `${sprite("list-tree", "icon icon--16 index-list__icon")}<span class="index-list__text"><span class="index-list__name"></span><span class="index-list__meta"></span></span>${index.pinnedAt ? sprite("pin", "icon icon--16 index-list__pin") : ""}${sprite("chevron-right", "icon icon--16 index-list__go")}`;
		btn.querySelector(".index-list__name").textContent = index.name;
		const follows = index.follow && index.about ? ` · follows ${aboutName(index.about, state.boxes)}` : "";
		btn.querySelector(".index-list__meta").textContent = countWords(index) + follows;
		li.append(btn);
		ul.append(li);
	}
	listEl.append(ul);
}

/** What the tree's "···" menus do (controllers/index-tree.js). */
const treeHooks = {
	addCards: (index) => openPicker(index),
	newSection: (index, path) => openCreate({ parent: index, parentPath: path }),
	rename: (index) => renameIndex(index),
	pin: async (index) => {
		await pinIndex(index.id);
		changed();
		toast(findIndex(index.id)?.pinnedAt ? "Pinned. Open Details to drag its order." : "Sorted by newest again");
	},
	details: (index) => go(`index/${index.id}`),
	remove: (index) => confirmDelete(index),
	changed: () => changed(),
};

function suggestionsEl(list) {
	const box = el("section", "index-suggest");
	box.setAttribute("aria-labelledby", "index-suggest-title");
	const title = el("h2", "index-page__label", "Suggested");
	title.id = "index-suggest-title";
	box.append(title);
	for (const s of list.slice(0, SHOWN_SUGGESTIONS)) box.append(suggestionEl(s));
	if (list.length > SHOWN_SUGGESTIONS) box.append(el("p", "index-suggest__more", `${plural(list.length - SHOWN_SUGGESTIONS, "more suggestion")} after these.`));
	return box;
}

/** "You've saved 8 notes about travel. Turn this into an Index?" with a name to change, Accept, Edit and Not now. */
function suggestionEl(s) {
	const card = el("article", "index-suggest__card");
	const topic = s.about.tag ? s.about.tag.replace(/-/g, " ") : s.name;
	const text = el("p", "index-suggest__text");
	text.append(`You've saved ${s.noteIds.length} notes about `, el("strong", "", topic), ". Turn this into an Index?");
	const label = el("label", "index-suggest__field");
	label.append(el("span", "index-suggest__field-name", "Name"));
	const input = el("input", "name-input index-suggest__name");
	input.type = "text";
	input.maxLength = MAX_INDEX_NAME;
	input.value = s.name;
	input.autocomplete = "off";
	label.append(input);
	const why = el("p", "index-suggest__why", `${aboutName(s.about, state.boxes)} · suggested by the app. Nothing is made until you say yes.`);
	const row = el("div", "index-suggest__actions");
	const accept = el("button", "btn btn--dark index-suggest__accept", "Accept");
	accept.type = "button";
	const edit = el("button", "btn btn--outline", "Edit first");
	edit.type = "button";
	const dismiss = el("button", "btn index-suggest__dismiss", "Not now");
	dismiss.type = "button";
	dismiss.setAttribute("aria-label", `Not now: no Index for ${topic}`);
	row.append(accept, edit, dismiss);
	card.append(text, label, why, row);
	const make = async () => {
		const name = cleanIndexName(input.value) || s.name;
		const index = await createIndex({ name, about: s.about, follow: true, noteIds: s.noteIds });
		haptic("success");
		toast(`Made the ${index.name} Index`);
		markDirty({ now: true });
		checkIndexes();
		drawList();
	};
	accept.addEventListener("click", make);
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			make();
		}
	});
	edit.addEventListener("click", () => openCreate({ suggestion: { ...s, name: cleanIndexName(input.value) || s.name } }));
	dismiss.addEventListener("click", async () => {
		await dismissSuggestion(s.key);
		markDirty({ now: true });
		checkIndexes();
		drawList();
		toast("Okay. It won't be suggested again.");
	});
	return card;
}

// ---- The creation dialog -------------------------------------------------

/**
 * Makes an Index once the person says so: a name, the cards it points to
 * (from a suggestion, each one ticked and free to untick), and whether new
 * cards about the same topic join it on their own. `with` starts it with a card.
 */
export function openCreate({ suggestion = null, withNote = null, parent = null, parentPath = "" } = {}) {
	const wrap = el("div", "index-create");
	const nameLabel = el("label", "index-create__field");
	nameLabel.append(el("span", "index-create__label", "Name"));
	const name = el("input", "name-input index-create__name");
	Object.assign(name, { type: "text", maxLength: MAX_INDEX_NAME, autocomplete: "off", enterKeyHint: "done", placeholder: "Index name", value: suggestion?.name || "" });
	nameLabel.append(name);
	const noteLabel = el("label", "index-create__field");
	noteLabel.append(el("span", "index-create__label", "What it's for (optional)"));
	const note = el("textarea", "name-input index-create__note");
	Object.assign(note, { rows: 2, maxLength: MAX_INDEX_NOTE, placeholder: "A few words for later" });
	noteLabel.append(note);
	wrap.append(nameLabel, noteLabel);

	let follow = null;
	const picked = new Set(suggestion ? suggestion.noteIds : withNote ? [withNote.id] : []);
	if (suggestion) {
		const row = el("div", "index-create__follow");
		const words = el("span", "index-create__follow-text");
		words.append(el("strong", "", "Smart Indexer"), el("span", "", `Add new cards about ${aboutName(suggestion.about, state.boxes)} from now on. You can take any out.`));
		follow = el("button", "toggle");
		follow.type = "button";
		follow.setAttribute("role", "switch");
		follow.setAttribute("aria-checked", "true");
		follow.setAttribute("aria-label", "Smart Indexer: add new cards from now on");
		follow.append(el("span", "toggle__knob"));
		follow.addEventListener("click", () => follow.setAttribute("aria-checked", String(follow.getAttribute("aria-checked") !== "true")));
		row.append(words, follow);
		wrap.append(row);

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
			toast("Give the Index a name first");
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
			go(`index/${index.id}`);
		}
	};
	name.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			submit();
		}
	});
	showSheet({
		title: suggestion ? "Make this Index" : parent ? `New section in ${parent.name}` : "New Index",
		text: suggestion ? "Pick the cards it points to. They stay where they are: in their boxes, tags and other Indexes." : parent ? "A section is an Index inside another. It can hold cards and more sections." : withNote ? "It starts with this card. The card stays where it is." : "An Index points to cards and other Indexes, like a table of contents.",
		content: wrap,
		actions: [
			{ label: "Create Index", style: "dark", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => name.focus(), 350);
}

// ---- One Index: two columns ------------------------------------------------

/** Draws one Index: what it is on the left, what it points to on the right. False when it's gone. */
function drawDetail(id) {
	const index = findIndex(id);
	if (!index) return false;
	// Pinned, its entries are one list to drag into order; otherwise an accordion of its sections and cards.
	detailEl.replaceChildren(infoEl(index), index.pinnedAt ? entriesEl(index) : entriesTreeEl(index));
	return true;
}

function infoEl(index) {
	const side = el("aside", "index-info");
	side.setAttribute("aria-label", "About this Index");
	side.append(el("p", "index-info__eyebrow", "Index"));
	const title = el("h1", "page__title index-info__title", index.name);
	title.id = "index-title";
	side.append(title);
	// One quiet line of facts under the name, instead of a table of them.
	side.append(el("p", "index-info__meta", [countWords(index), `Made ${shortDay(index.createdAt)}`, index.pinnedAt ? "Your order" : "Newest first"].join(" · ")));
	if (index.note) side.append(el("p", "index-info__note", index.note));

	if (index.about) {
		const row = el("div", "index-info__follow");
		const words = el("span", "index-create__follow-text");
		words.append(el("strong", "", "Smart Indexer"), el("span", "", `New cards tagged ${aboutName(index.about, state.boxes)} join on their own.`));
		const sw = el("button", "toggle");
		sw.type = "button";
		sw.setAttribute("role", "switch");
		sw.setAttribute("aria-checked", String(!!index.follow));
		sw.setAttribute("aria-label", "Smart Indexer: add new cards on their own");
		sw.append(el("span", "toggle__knob"));
		sw.addEventListener("click", async () => {
			const on = !index.follow;
			await changeIndex(index.id, (x) => {
				const { follow: _f, ...rest } = x;
				// Turned on again, it follows from now: cards made while it was off stay out.
				return on ? { ...rest, follow: true, approvedAt: new Date().toISOString() } : rest;
			});
			changed();
			if (on) checkIndexes();
		});
		row.append(words, sw);
		side.append(row);
	}

	const parents = indexesWith(state.indexes, "index", index.id);
	if (parents.length) {
		const p = el("div", "index-info__parents");
		p.append(el("span", "index-info__parents-label", "Inside "));
		parents.forEach((x, i) => {
			const a = el("button", "index-info__link", x.name);
			a.type = "button";
			a.dataset.openIndex = x.id;
			p.append(...(i ? [", "] : []), a);
		});
		side.append(p);
	}
	const levels = depthOver(state.indexes, index.id) + 1 + depthUnder(state.indexes, index.id);
	if (levels > SOFT_DEPTH) side.append(el("p", "index-info__warn", `This Index sits in ${levels} levels of Indexes. Lists that deep can be hard to follow, so ${SOFT_DEPTH} levels or fewer reads best.`));

	const tools = el("div", "index-info__tools");
	// Short words on the buttons; the full name for screen readers and on pointing.
	const tool = (label, icon, onClick, extra = {}) => {
		const b = el("button", "index-info__tool");
		b.type = "button";
		b.innerHTML = `${sprite(icon)}<span></span>`;
		b.querySelector("span").textContent = label;
		if (extra["aria-label"]) b.title = extra["aria-label"];
		for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
		b.addEventListener("click", onClick);
		tools.append(b);
	};
	tool(index.pinnedAt ? "Unpin" : "Pin", "pin", async () => {
		await pinIndex(index.id);
		changed();
	}, { "aria-pressed": String(!!index.pinnedAt), "aria-label": index.pinnedAt ? "Unpin: sort by newest again" : "Pin to order by hand" });
	tool("Rename", "pencil", () => renameIndex(index));
	tool(index.note ? "Edit note" : "Add note", "notebook-pen", () => editNote(index));
	tool("Delete", "trash", () => confirmDelete(index), { class: "index-info__tool index-info__tool--danger", "aria-label": "Delete Index" });
	side.append(tools);
	return side;
}

/** The Index's sections (fold open) before its cards, newest first, as the accordion (controllers/index-tree.js). */
function entriesTreeEl(index) {
	const main = el("section", "index-entries");
	main.setAttribute("aria-labelledby", "index-entries-title");
	const head = el("div", "index-entries__head");
	const h = el("h2", "index-entries__title", "Entries");
	h.id = "index-entries-title";
	const count = liveEntries(index, noteById(), indexById()).length;
	if (count) h.append(el("span", "index-entries__count", String(count)));
	const section = el("button", "shelf__new index-entries__section");
	section.type = "button";
	section.innerHTML = `${sprite("list-tree")}Section`;
	section.setAttribute("aria-label", `New section inside ${index.name}`);
	section.addEventListener("click", () => openCreate({ parent: index, parentPath: index.id }));
	const add = el("button", "shelf__new");
	add.type = "button";
	add.innerHTML = `${sprite("plus")}Add`;
	add.addEventListener("click", () => openPicker(index));
	const tools = el("div", "index-entries__tools");
	tools.append(viewSwitch(index), section, add);
	head.append(h, tools);
	main.append(head);
	if (!liveEntries(index, noteById(), indexById()).length) {
		main.append(el("p", "index-page__empty", "Nothing here yet. Add cards, or a section to sort them into. They stay where they are."));
		return main;
	}
	if (index.view === "masonry") {
		// Its sections stay a list to fold open; its cards show as cards.
		const sections = treeEl(treeHooks, { ...index, entries: index.entries.filter((e) => e.kind === "index") });
		if (sections.children.length) main.append(sections);
		main.append(masonryEl(index));
	} else main.append(treeEl(treeHooks, index));
	return main;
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

/**
 * The Index's cards as cards, in columns like the Cards view. Its order is
 * the list's; the columns may shift a card up or down to fill the room.
 */
function masonryEl(index) {
	const notes = noteById();
	const wall = el("div", "index-masonry");
	for (const e of orderedEntries(index)) {
		if (e.kind !== "note" || !notes.has(e.id)) continue;
		const n = notes.get(e.id);
		const shown = entryName(n);
		if (shown.hidden) {
			const tile = el("div", "tile index-masonry__private");
			tile.append(el("div", "card card--private incognito", "Private card"));
			wall.append(tile);
			continue;
		}
		const tile = tileEl(n);
		tile.dataset.openNote = n.id;
		if (shown.child) {
			tile.querySelector(".tile__on")?.remove();
			const on = el("p", "tile__on", shown.name.slice(0, shown.name.lastIndexOf(":")));
			tile.append(on);
		}
		wall.append(tile);
	}
	return wall;
}

function entriesEl(index) {
	const main = el("section", "index-entries");
	main.setAttribute("aria-labelledby", "index-entries-title");
	const head = el("div", "index-entries__head");
	const h = el("h2", "index-entries__title", "Entries");
	h.id = "index-entries-title";
	const add = el("button", "shelf__new");
	add.type = "button";
	add.innerHTML = `${sprite("plus")}Add`;
	add.addEventListener("click", () => openPicker(index));
	const tools = el("div", "index-entries__tools");
	tools.append(viewSwitch(index), add);
	head.append(h, tools);
	main.append(head);
	if (index.view === "masonry" && liveEntries(index, noteById(), indexById()).length) {
		main.append(masonryEl(index));
		return main;
	}

	const notes = noteById();
	const subs = indexById();
	const live = liveEntries(index, notes, subs);
	if (!live.length) {
		main.append(el("p", "index-page__empty", "Nothing here yet. Add cards or other Indexes. They stay where they are."));
		return main;
	}
	const ul = el("ul", "index-entries__list");
	if (index.pinnedAt) ul.classList.add("index-entries__list--ordered");
	for (const e of live) {
		const li = el("li", "index-row");
		li.dataset.kind = e.kind;
		li.dataset.id = e.id;
		const target = e.kind === "note" ? notes.get(e.id) : subs.get(e.id);
		const shown = e.kind === "note" ? entryName(target) : null;
		const name = e.kind === "note" ? shown.name : target.name;
		if (index.pinnedAt) {
			const grip = el("button", "index-row__grip");
			grip.type = "button";
			grip.innerHTML = sprite("grip");
			grip.setAttribute("aria-label", `Move ${name}. Arrow keys move it up or down.`);
			grip.dataset.grip = "";
			li.append(grip);
		}
		const open = el("button", "index-row__open");
		open.type = "button";
		if (e.kind === "note" && !shown.hidden) open.dataset.openNote = e.id;
		else if (e.kind === "index") open.dataset.openIndex = e.id;
		const kind = e.kind === "note" ? typeIcon(shown.hidden ? "note" : cardType(target) || "note", "icon icon--16 index-row__kind") : sprite("list-tree", "icon icon--16 index-row__kind index-row__kind--index");
		open.innerHTML = `${shown?.child ? '<span class="index-tree__child" aria-hidden="true">⤷</span>' : ""}${kind}<span class="index-row__text"><span class="index-row__name"></span><span class="index-row__meta"></span></span>`;
		open.querySelector(".index-row__name").textContent = name;
		const meta = [e.kind === "index" ? `Index · ${countWords(target)}` : "", `Added ${shortDay(e.addedAt)}`, e.by === "indexer" ? "by the Smart Indexer" : ""].filter(Boolean);
		open.querySelector(".index-row__meta").textContent = meta.join(" · ");
		const remove = el("button", "index-row__remove");
		remove.type = "button";
		remove.innerHTML = sprite("x");
		remove.setAttribute("aria-label", `Take ${name} off this Index`);
		remove.title = "Take off this Index";
		remove.dataset.remove = "";
		li.append(open, remove);
		ul.append(li);
	}
	main.append(ul);
	return main;
}

/**
 * The × asks first: one stray tap took an entry off before the person saw it go.
 * Only the pointer goes; the card or Index stays everywhere else.
 */
function askRemoveOne(index, kind, id) {
	const target = kind === "note" ? state.notes.find((n) => n.id === id) : findIndex(id);
	const name = kind === "note" ? shortName(target || {}) : target?.name || "this Index";
	showSheet({
		title: "Take off this Index?",
		text: `Take “${name}” off “${index.name}”? ${kind === "note" ? "The card stays in your cards and boxes." : "The Index itself stays."}`,
		actions: [
			{ label: "Take off", style: "outline-danger", onClick: () => removeOne(index, kind, id) },
			{ label: "Cancel", style: "white" },
		],
	});
}

async function removeOne(index, kind, id) {
	const target = kind === "note" ? state.notes.find((n) => n.id === id) : findIndex(id);
	await removeFromIndex(index.id, kind, id);
	haptic("tap");
	changed();
	toast(kind === "note" ? `${shortName(target || {})} is off this Index. The card is still in your cards and boxes.` : `${target?.name || "That Index"} is off this Index. It is still there.`);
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
		title: index.note ? "Edit note" : "Add a note",
		value: index.note || "",
		max: MAX_INDEX_NOTE,
		label: "What this Index is for",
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
 * for its name to be typed first, like a box with cards in it.
 */
function confirmDelete(index) {
	const remove = async () => {
		await deleteIndex(index.id);
		markDirty({ now: true });
		checkIndexes();
		toast(index.entries.length ? "Index deleted. Your cards are all still here." : "Index deleted");
		if (parseHash().path === "index") drawList();
		else go("index", { replace: true });
	};
	if (!index.entries.length) {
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
	const wrap = el("div", "box-name");
	const input = el("input", "name-input box-name__input box-name__input--danger");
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
		text: `“${index.name}” points to ${plural(index.entries.length, "thing")}. Only the Index goes: every card stays, with its boxes, tags and other Indexes. Type its name to delete it.`,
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

/** Search your cards and Indexes and tap to add or take off. Nesting never makes a loop. */
function openPicker(index) {
	const wrap = el("div", "index-pick");
	const input = el("input", "name-input index-pick__search");
	Object.assign(input, { type: "search", placeholder: "Search cards and Indexes", autocomplete: "off" });
	input.setAttribute("aria-label", "Search cards and Indexes");
	const ul = el("ul", "rows index-pick__list");
	const warn = el("p", "index-pick__warn");
	warn.hidden = true;
	wrap.append(input, warn, ul);
	const draw = () => {
		const cur = findIndex(index.id);
		if (!cur) return;
		const q = input.value.trim().toLowerCase();
		const has = new Set(cur.entries.map((e) => `${e.kind}:${e.id}`));
		const rows = [];
		for (const x of state.indexes) if (x.id !== cur.id && (!q || x.name.toLowerCase().includes(q)) && !wouldLoop(state.indexes, cur.id, x.id)) rows.push({ kind: "index", id: x.id, name: x.name });
		const notes = withoutPrivate(state.notes);
		for (const n of notes) {
			if (rows.length >= 40) break;
			const name = shortName(n);
			if (!q || name.toLowerCase().includes(q) || (n.tags || []).some((t) => t.includes(q.replace(/^#/, "")))) rows.push({ kind: "note", id: n.id, name, note: n });
		}
		ul.replaceChildren();
		for (const r of rows) {
			const li = el("li");
			const b = el("button", "row box-pick__row");
			b.type = "button";
			b.dataset.kind = r.kind;
			b.dataset.pick = r.id;
			b.setAttribute("aria-pressed", String(has.has(`${r.kind}:${r.id}`)));
			b.innerHTML = `${r.kind === "index" ? sprite("list-tree") : typeIcon(cardType(r.note) || "note", "icon icon--16")}<span class="row__label"></span>${sprite("check", "icon icon--16 box-pick__check")}`;
			b.querySelector(".row__label").textContent = r.kind === "index" ? `${r.name} (Index)` : r.name;
			li.append(b);
			ul.append(li);
		}
		if (!rows.length) ul.append(el("li", "index-page__empty", "Nothing found."));
	};
	input.addEventListener("input", draw);
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		if (!b) return;
		const { kind, pick } = b.dataset;
		const on = b.getAttribute("aria-pressed") === "true";
		if (on) await removeFromIndex(index.id, kind, pick);
		else {
			if (kind === "index" && tooDeep(state.indexes, index.id, pick)) {
				warn.hidden = false;
				warn.textContent = `Added. That makes more than ${SOFT_DEPTH} levels of Indexes, which can be hard to read.`;
			}
			await addToIndex(index.id, kind, pick);
		}
		markDirty({ now: true });
		draw();
		ul.querySelector(`[data-pick="${pick}"]`)?.focus({ preventScroll: true });
	});
	draw();
	showSheet({ title: `Add to ${index.name}`, text: "Tap to add or take off. Cards stay where they are.", content: wrap, actions: [{ label: "Done", style: "dark" }], onDismiss: () => redraw() });
	// "Done" closes it as an action: draw the page again either way.
	document.addEventListener("sheet:closed", () => redraw(), { once: true });
	setTimeout(() => input.focus(), 350);
}

/** A card menu's "Add to Index": every Index, ticked where the card is. */
export function chooseIndexes(note) {
	const ul = el("ul", "rows box-pick");
	const draw = () => {
		ul.replaceChildren();
		for (const x of state.indexes) {
			const li = el("li");
			const b = el("button", "row box-pick__row");
			b.type = "button";
			b.dataset.pick = x.id;
			b.setAttribute("aria-pressed", String(x.entries.some((e) => e.kind === "note" && e.id === note.id)));
			b.innerHTML = `${sprite("list-tree")}<span class="row__label"></span>${sprite("check", "icon icon--16 box-pick__check")}`;
			b.querySelector(".row__label").textContent = x.name;
			li.append(b);
			ul.append(li);
		}
	};
	draw();
	ul.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-pick]");
		const x = b && findIndex(b.dataset.pick);
		if (!x) return;
		const on = b.getAttribute("aria-pressed") === "true";
		await (on ? removeFromIndex(x.id, "note", note.id) : addToIndex(x.id, "note", note.id));
		markDirty({ now: true });
		draw();
		ul.querySelector(`[data-pick="${x.id}"]`)?.focus({ preventScroll: true });
		toast(on ? `Taken off ${x.name}` : `Added to ${x.name}`);
	});
	showSheet({
		title: "Add to Index",
		text: state.indexes.length ? "A card can be in many Indexes. It stays in its boxes too." : "You have no Indexes yet. Make one and this card goes in it.",
		content: ul,
		actions: [
			{ label: "New Index", style: "outline", onClick: () => openCreate({ withNote: note }) },
			{ label: "Done", style: "dark" },
		],
	});
}

// ---- Wiring: opening, removing, and moving by hand on a pinned Index --------

let drag = null;

function startDrag(e, grip) {
	const li = grip.closest(".index-row");
	const rows = [...li.parentElement.children];
	// Every size is read once, when the drag begins.
	const boxes = rows.map((r) => r.getBoundingClientRect());
	const from = rows.indexOf(li);
	// How far a row steps aside: the distance from one row to the next.
	const step = rows.length > 1 ? boxes[1].top - boxes[0].top : boxes[from].height;
	drag = { li, rows, mids: boxes.map((b) => b.top + b.height / 2), from, to: from, y: e.clientY, step, id: parseHash().path.slice(6) };
	li.classList.add("index-row--lifted");
	grip.setPointerCapture(e.pointerId);
}

function moveDrag(e) {
	if (!drag) return;
	const { li, rows, mids, from, step } = drag;
	const dy = e.clientY - drag.y;
	li.style.translate = `0 ${dy}px`;
	const y = mids[from] + dy;
	let to = from;
	while (to < mids.length - 1 && y > mids[to + 1]) to++;
	while (to > 0 && y < mids[to - 1]) to--;
	drag.to = to;
	// The rows in the way step aside to make room.
	rows.forEach((r, i) => {
		if (r === li) return;
		const shift = from < to && i > from && i <= to ? -step : to < from && i >= to && i < from ? step : 0;
		r.style.translate = shift ? `0 ${shift}px` : "";
	});
}

async function endDrag() {
	if (!drag) return;
	const { li, rows, from, to, id } = drag;
	drag = null;
	li.classList.remove("index-row--lifted");
	rows.forEach((r) => (r.style.translate = ""));
	if (from !== to) await moveLive(id, from, to);
}

/** Moves among the entries shown (a gone card is left where it is in the stored list). */
async function moveLive(id, from, to) {
	const index = findIndex(id);
	if (!index) return;
	const live = liveEntries(index, noteById(), indexById());
	const at = (i) => index.entries.indexOf(live[i]);
	await moveInIndex(id, at(from), at(to));
	changed();
	detailEl.querySelectorAll("[data-grip]")[to]?.focus({ preventScroll: true });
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
			const openIdx = e.target.closest("[data-open-index]");
			if (openIdx) return go(`index/${openIdx.dataset.openIndex}`);
			const openNote = e.target.closest("[data-open-note]");
			if (openNote) return go(`note/${openNote.dataset.openNote}`);
			const remove = e.target.closest("[data-remove]");
			if (remove) {
				const li = remove.closest(".index-row");
				const index = findIndex(parseHash().path.slice(6));
				if (index) askRemoveOne(index, li.dataset.kind, li.dataset.id);
			}
		});
	}
	detailEl.addEventListener("pointerdown", (e) => {
		const grip = e.target.closest("[data-grip]");
		if (grip && e.button === 0) {
			e.preventDefault();
			startDrag(e, grip);
		}
	});
	detailEl.addEventListener("pointermove", moveDrag);
	detailEl.addEventListener("pointerup", endDrag);
	detailEl.addEventListener("pointercancel", endDrag);
	detailEl.addEventListener("keydown", (e) => {
		const grip = e.target.closest("[data-grip]");
		if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
		e.preventDefault();
		const grips = [...detailEl.querySelectorAll("[data-grip]")];
		const from = grips.indexOf(grip);
		const to = from + (e.key === "ArrowUp" ? -1 : 1);
		if (to >= 0 && to < grips.length) moveLive(parseHash().path.slice(6), from, to);
	});
	$("#index-new").addEventListener("click", () => openCreate());
	// The Smart Indexer added cards, or another device's Indexes came in: the open page follows.
	window.addEventListener("sy-indexes-changed", redraw);
}
wire();
