// The shelf: making, naming, searching and deleting boxes, and putting
// cards in them (from the long-press menu's "Add to Box", or the boxes
// on the reader's Details tab).
import { copyItem } from "../models/copied.js";
import { initShelfSuggestions } from "./shelf-suggestions.js";
import { db } from "../models/db.js";
import { SHELF_SORTS, boxesWith, boxNotes, boxNameTaken, cleanBoxName, createBox, deleteBox, findBox, MAX_BOX_NAME, renameBox, setBoxTag, toggleCard, togglePinBox } from "../models/shelf.js";
import { allTags, cleanTag } from "../models/tags.js";
import { currentReaderNote } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { readerBoxes } from "../views/reader/elements.js";
import { isPlayable } from "../views/reader/music.js";
import { isDrawer, setDrawer, side } from "../views/side.js";
import { openBoxId, refreshShelf, renderShelf, shelfGrid, shelfSearch, sizeShelf } from "../views/shelf.js";
import { go, parseHash } from "./router.js";
import { pinsRow } from "../views/pins.js";
import { searchHistory, showSearch } from "./search.js";
import { openInNewTab, openInSplit } from "./strip.js";
import { markDirty } from "./sync.js";

/**
 * A sheet that asks for a box's name and, under it, a tag to fill the box by
 * (a smart box: cards with that tag go in on their own). `onSave(name, tag)`
 * runs once the name is fine.
 */
function askBoxName({ title, value = "", tag = "", exceptId = "", save, onSave }) {
	const wrap = document.createElement("div");
	wrap.className = "box-name";
	const input = document.createElement("input");
	input.className = "name-input box-name__input";
	input.type = "text";
	input.placeholder = "Box name";
	input.maxLength = MAX_BOX_NAME;
	input.autocomplete = "off";
	input.enterKeyHint = "done";
	input.setAttribute("aria-label", "Box name");
	input.value = value;
	wrap.append(input);
	// The tag that fills it, with the tags in use to pick from.
	const smart = document.createElement("label");
	smart.className = "box-name__smart";
	const smartLabel = document.createElement("span");
	smartLabel.className = "box-name__smart-label";
	smartLabel.textContent = "Fill it by a tag (optional)";
	const tagInput = document.createElement("input");
	tagInput.className = "name-input box-name__input box-name__tag";
	tagInput.type = "text";
	tagInput.placeholder = "#tag";
	tagInput.maxLength = 41;
	tagInput.autocomplete = "off";
	tagInput.autocapitalize = "off";
	tagInput.enterKeyHint = "done";
	tagInput.value = tag ? `#${tag}` : "";
	const list = document.createElement("datalist");
	list.id = "box-tag-list";
	for (const t of allTags().slice(0, 40)) list.append(Object.assign(document.createElement("option"), { value: `#${t}` }));
	tagInput.setAttribute("list", list.id);
	const hint = document.createElement("span");
	hint.className = "box-name__hint";
	hint.textContent = "Every card with this tag goes in this box on its own, now and later.";
	smart.append(smartLabel, tagInput, list, hint);
	wrap.append(smart);

	const submit = async () => {
		const name = cleanBoxName(input.value);
		if (!name) {
			input.focus();
			return;
		}
		if (boxNameTaken(name, exceptId)) {
			toast("A box with that name is on your shelf");
			input.focus();
			return;
		}
		hideSheet();
		await onSave(name, cleanTag(tagInput.value));
	};
	for (const field of [input, tagInput])
		field.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				submit();
			}
		});
	showSheet({
		title,
		content: wrap,
		actions: [
			{ label: save, style: "dark", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => input.focus(), 350);
}

/** The card open in the reader shows its boxes anew. */
function refreshReaderBoxes(note) {
	const open = currentReaderNote();
	if (open && open.id === note.id) import("../views/reader/tags.js").then((m) => m.fillBoxes(open));
}

function newBox({ thenAdd } = {}) {
	const onSave = async (name, tag) => {
		const box = await createBox(name, { tag });
		if (thenAdd) await toggleCard(findBox(box.id) || box, thenAdd.id);
		markDirty({ now: true });
		refreshShelf();
		if (thenAdd) refreshReaderBoxes(thenAdd);
		toast(thenAdd ? `Added to ${box.name}` : tag ? `${box.name} is on your shelf, filling itself with #${tag}` : `${box.name} is on your shelf`);
	};
	askBoxName({ title: "New Box", save: "Make box", onSave });
}

/**
 * Makes a box out of a group of cards found on home (a theme, or a search):
 * asks for its name (`name` to start with), and with `tag` offers to keep
 * filling it by that tag. Then opens it.
 */
export function makeBoxFrom({ name = "", tag = "", cards = [] }) {
	const onSave = async (boxName, boxTag) => {
		// A smart box holds its tagged cards on its own: only the others are put in.
		const tagged = new Set(boxTag ? state.notes.filter((n) => (n.tags || []).includes(boxTag)).map((n) => n.id) : []);
		const box = await createBox(boxName, { tag: boxTag, cards: cards.filter((id) => !tagged.has(id)) });
		markDirty({ now: true });
		refreshShelf();
		toast(`${box.name} is on your shelf`);
		go(`shelf/${box.id}`);
	};
	askBoxName({ title: "Make it a box", value: cleanBoxName(name), tag, save: "Make box", onSave });
}

/** The long-press menu's "Add to Box": every box, ticked where the card is. */
export function chooseBoxes(note) {
	const list = document.createElement("ul");
	list.className = "rows box-pick";
	const draw = () => {
		const inBoxes = new Set(boxesWith(note.id).map((b) => b.id));
		list.innerHTML = "";
		for (const box of state.boxes) {
			const li = document.createElement("li");
			const btn = document.createElement("button");
			btn.className = "row box-pick__row";
			btn.type = "button";
			btn.dataset.pick = box.id;
			btn.setAttribute("aria-pressed", String(inBoxes.has(box.id)));
			btn.innerHTML = `<svg class="icon icon--16"><use href="#i-archive" /></svg><span class="row__label"></span><svg class="icon icon--16 box-pick__check"><use href="#i-check" /></svg>`;
			btn.querySelector(".row__label").textContent = box.name;
			li.append(btn);
			list.append(li);
		}
	};
	draw();
	list.addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-pick]");
		const box = btn && findBox(btn.dataset.pick);
		if (!box) return;
		const added = await toggleCard(box, note.id);
		draw();
		list.querySelector(`[data-pick="${box.id}"]`).focus({ preventScroll: true });
		markDirty({ now: true });
		refreshShelf();
		refreshReaderBoxes(note);
		toast(added ? `Added to ${box.name}` : `Taken out of ${box.name}`);
	});
	showSheet({
		title: "Add to Box",
		text: state.boxes.length ? "" : "You have no boxes yet. Make one and this card goes in it.",
		content: list,
		actions: [
			{ label: "New box", style: "outline", onClick: () => newBox({ thenAdd: note }) },
			{ label: "Done", style: "dark" },
		],
	});
}

const boxActions = {
	play(box) {
		document.dispatchEvent(new CustomEvent("music:queue", { detail: { box: box.id } }));
	},
	"new-note"(box) {
		import("./composer/composer.js").then((m) => m.openEditor(null, { box: box.id }));
	},
	async pin(box) {
		const pinned = await togglePinBox(box);
		markDirty({ now: true });
		refreshShelf();
		toast(pinned ? "Pinned to the front of the shelf" : "Unpinned");
	},
	/** The cards of this box, searched on Cards (the "in:" word, the box's name with dashes). */
	"search-in"(box) {
		const q = `in:${box.name.trim().replace(/\s+/g, "-")}`;
		go("cards");
		showSearch(q);
		searchHistory(q);
	},
	/** A second box with the same cards (and tag), named "… copy". */
	async duplicate(box) {
		let name = cleanBoxName(`${box.name} copy`);
		for (let n = 2; boxNameTaken(name); n++) name = cleanBoxName(`${box.name} copy ${n}`);
		await createBox(name, { tag: box.tag || "", cards: box.cards });
		markDirty({ now: true });
		refreshShelf();
		toast(`Made ${name}`);
	},
	async "copy-id"(box) {
		try {
			await navigator.clipboard.writeText(box.id);
			toast("Copied the box's ID");
		} catch (_) {
			toast("Could not copy");
		}
	},
	async copy(box) {
		const titles = boxNotes(box).map((n) => n.title || (n.article && n.article.title) || "").filter(Boolean);
		const text = [box.name, ...titles.map((t) => `- ${t}`)].join("\n");
		copyItem("box", box.id, text);
		try {
			await navigator.clipboard.writeText(text);
			toast("Copied");
		} catch (_) {
			toast("Copied to paste on a canvas");
		}
	},
	rename(box) {
		const onSave = async (name, tag) => {
			await renameBox(findBox(box.id) || box, name);
			const now = findBox(box.id) || box;
			if ((now.tag || "") !== tag) await setBoxTag(now, tag);
			markDirty({ now: true });
			refreshShelf();
			toast("Box saved");
		};
		askBoxName({ title: "Rename Box", value: box.name, tag: box.tag || "", exceptId: box.id, save: "Save", onSave });
	},
	delete(box) {
		if (!boxNotes(box).length) {
			showSheet({
				title: "Delete empty box?",
				text: `Delete “${box.name}”?`,
				actions: [
					{ label: "Delete box", style: "outline-danger", onClick: async () => {
						await deleteBox(box);
						markDirty({ now: true });
						if (parseHash().path === `shelf/${box.id}`) go("shelf");
						refreshShelf();
						toast("Box deleted");
					} },
					{ label: "Cancel", style: "white" },
				],
			});
			return;
		}
		// Typing the box's name first keeps a box from going by a slip of the finger.
		const wrap = document.createElement("div");
		wrap.className = "box-name";
		const input = document.createElement("input");
		input.className = "name-input box-name__input box-name__input--danger";
		input.type = "text";
		input.placeholder = box.name;
		input.autocomplete = "off";
		input.spellcheck = false;
		input.setAttribute("aria-label", `Type ${box.name} to delete it`);
		wrap.append(input);
		const matches = () => cleanBoxName(input.value) === box.name;
		const remove = async () => {
			if (!matches()) {
				input.focus();
				return;
			}
			hideSheet();
			await deleteBox(box);
			markDirty({ now: true });
			if (parseHash().path === `shelf/${box.id}`) go("shelf");
			refreshShelf();
			toast("Box deleted");
		};
		showSheet({
			tone: "danger",
			title: "Delete Box",
			text: `The cards in “${box.name}” stay in your notes, but the box is gone for good. Type its name to delete it.`,
			content: wrap,
			actions: [
				{ label: "Delete box", style: "ghost", close: false, onClick: remove },
				{ label: "Cancel", style: "white" },
			],
		});
		const btn = wrap.parentElement.querySelector(".sheet__actions .btn");
		btn.disabled = true;
		input.addEventListener("input", () => (btn.disabled = !matches()));
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				remove();
			}
		});
		setTimeout(() => input.focus(), 350);
	},
};

/**
 * A box's menu, from its "…" in the side panel, or a right-click on it (in the
 * panel, on the Shelf, or pinned on Home). It runs the same actions as the box page.
 */
function showBoxMenu(box, { at = null, anchor = null, onClose } = {}) {
	const items = [{ id: "open", label: "Open", key: "O" }];
	if (!isDrawer()) {
		items.push({ id: "open-in", label: "Open in", sub: [{ id: "tab", label: "New tab", key: "T" }, { id: "split", label: "Split right", key: "V" }] });
	}
	items.push("-");
	if (boxNotes(box).some(isPlayable)) items.push({ id: "play", label: "Play box", key: "Y" });
	items.push(
		{ id: "new-note", label: "New card in this box", key: "N" },
		{ id: "search-in", label: "Search in this box", key: "S", disabled: !boxNotes(box).length },
		"-",
		{ id: "rename", label: "Rename box", key: "R" },
		{ id: "duplicate", label: "Duplicate box", key: "U" },
		{ id: "pin", label: box.pinnedAt ? "Unpin box" : "Pin box", key: "P" },
		"-",
		{ id: "copy", label: "Copy box", key: "C" },
		{ id: "copy-id", label: "Copy box ID", key: "I" },
		"-",
		{ id: "delete", label: "Delete box", key: "D", danger: true },
	);
	openPopMenu({
		items,
		...(at ? { at } : { anchor }),
		label: box.name,
		onClose,
		onPick: (action) => {
			if (isDrawer()) setDrawer(false);
			const current = findBox(box.id);
			if (!current) return;
			const path = `shelf/${box.id}`;
			if (action === "open") go(path);
			else if (action === "tab") openInNewTab(path);
			else if (action === "split") openInSplit(path);
			else boxActions[action]?.(current);
		},
	});
}

function openBoxMenu(button, at) {
	const box = findBox(button.dataset.boxMore);
	if (!box) return;
	button.setAttribute("aria-expanded", "true");
	showBoxMenu(box, { at, anchor: button, onClose: () => button.setAttribute("aria-expanded", "false") });
}

/** The menu on empty room on the Shelf: a new box, the order, Play all. */
function showShelfMenu(at) {
	const sorts = Object.entries(SHELF_SORTS).map(([id, label]) => ({ id: `sort:${id}`, label, value: id === state.shelfSort ? "✓" : "" }));
	openPopMenu({
		items: [{ id: "new", label: "New box", key: "N" }, { id: "sort", label: "Sort by", sub: sorts }, { id: "play", label: "Play all", key: "Y", disabled: !state.notes.some(isPlayable) }],
		at,
		label: "Shelf",
		onPick: (what) => {
			if (what === "new") newBox();
			else if (what === "play") document.dispatchEvent(new CustomEvent("music:queue", { detail: {} }));
			else if (what.startsWith("sort:") && what.slice(5) !== state.shelfSort) {
				state.shelfSort = what.slice(5);
				db.setSetting("shelfSort", state.shelfSort);
				renderShelf();
			}
		},
	});
}

export function initShelf() {
	// The same chips under the box as Home's search has (controllers/shelf-suggestions.js).
	initShelfSuggestions(renderShelf);
	// Keys typed faster than a frame draw the shelf once, for the last of them.
	let typing = 0;
	shelfSearch.addEventListener("input", () => {
		cancelAnimationFrame(typing);
		typing = requestAnimationFrame(renderShelf);
	});
	shelfSearch.addEventListener("keydown", (e) => {
		if (e.key === "Enter") shelfSearch.blur();
	});
	document.getElementById("shelf-search-clear").addEventListener("click", () => {
		shelfSearch.value = "";
		renderShelf();
		shelfSearch.blur();
	});
	window.addEventListener("resize", sizeShelf);

	// The boxes on the reader's Details tab.
	readerBoxes.addEventListener("click", (e) => {
		const open = e.target.closest("[data-box-open]");
		if (open) {
			go(`shelf/${open.dataset.boxOpen}`);
			return;
		}
		const note = currentReaderNote();
		if (e.target.closest("[data-box-add]") && note) chooseBoxes(note);
	});
	shelfGrid.addEventListener("click", (e) => {
		const box = e.target.closest("[data-box]");
		if (box) go(`shelf/${box.dataset.box}`);
	});
	document.getElementById("box-new").addEventListener("click", () => newBox());
	// A right-click on a box (on the Shelf, or pinned on Home) offers its menu; on empty room, the Shelf's.
	shelfGrid.addEventListener("contextmenu", (e) => {
		const tile = e.target.closest("[data-box]");
		const box = tile && findBox(tile.dataset.box);
		e.preventDefault();
		if (box) showBoxMenu(box, { at: { x: e.clientX, y: e.clientY } });
		else showShelfMenu({ x: e.clientX, y: e.clientY });
	});
	pinsRow.addEventListener("contextmenu", (e) => {
		const pin = e.target.closest(".home-pin--box");
		const box = pin && findBox(pin.dataset.nav.slice(6));
		if (!box) return;
		e.preventDefault();
		showBoxMenu(box, { at: { x: e.clientX, y: e.clientY } });
	});
	// Sort: the icon opens a short menu; a pick sorts the boxes and closes it.
	const sortBtn = document.getElementById("shelf-sort-btn");
	const sortMenu = document.getElementById("shelf-sort-menu");
	const closeSort = ({ focus = false } = {}) => {
		if (sortMenu.hidden) return;
		sortMenu.hidden = true;
		sortBtn.setAttribute("aria-expanded", "false");
		if (focus) sortBtn.focus({ preventScroll: true });
	};
	sortBtn.addEventListener("click", () => {
		if (!sortMenu.hidden) return closeSort();
		sortMenu.hidden = false;
		sortBtn.setAttribute("aria-expanded", "true");
		(sortMenu.querySelector('[aria-checked="true"]') || sortMenu.querySelector("button")).focus({ preventScroll: true });
	});
	sortMenu.addEventListener("click", (e) => {
		const item = e.target.closest("[data-sort]");
		if (!item) return;
		closeSort({ focus: true });
		if (item.dataset.sort === state.shelfSort) return;
		state.shelfSort = item.dataset.sort;
		db.setSetting("shelfSort", state.shelfSort);
		renderShelf();
	});
	sortMenu.addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			e.stopPropagation();
			closeSort({ focus: true });
		}
	});
	document.addEventListener("pointerdown", (e) => {
		if (!sortMenu.hidden && !e.target.closest(".shelf__sort-wrap")) closeSort();
	});
	// The box page and sidebar run the same actions.
	for (const action of Object.keys(boxActions)) {
		document.getElementById(`box-${action}`)?.addEventListener("click", () => {
			const box = findBox(openBoxId());
			if (box) boxActions[action](box);
		});
	}
	document.getElementById("shelf-play-all").addEventListener("click", () => document.dispatchEvent(new CustomEvent("music:queue", { detail: {} })));
	side.addEventListener("click", (e) => {
		const button = e.target.closest("[data-box-more]");
		if (button) openBoxMenu(button);
	});
	side.addEventListener("contextmenu", (e) => {
		const button = e.target.closest(".side__row--box")?.querySelector("[data-box-more]");
		if (!button) return;
		e.preventDefault();
		openBoxMenu(button, { x: e.clientX, y: e.clientY });
	});

}
