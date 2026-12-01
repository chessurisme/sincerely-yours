// The shelf: making, naming, searching and deleting boxes, and putting
// cards in them (from the long-press menu's "Add to Box", or the boxes line
// at the end of a card in the reader).
import { copyItem } from "../models/copied.js";
import { initShelfSuggestions } from "./shelf-suggestions.js";
import { db } from "../models/db.js";
import { boxesWith, boxNotes, boxNameTaken, cleanBoxName, createBox, deleteBox, findBox, MAX_BOX_NAME, renameBox, setBoxTag, toggleCard, togglePinBox } from "../models/shelf.js";
import { allTags, cleanTag } from "../models/tags.js";
import { currentReaderNote } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { readerBoxes } from "../views/reader/elements.js";
import { openBoxId, refreshShelf, renderShelf, shelfGrid, shelfSearch, sizeShelf } from "../views/shelf.js";
import { go } from "./router.js";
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

	// The boxes line at the end of a card in the reader.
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
	// A box's Play, and the shelf's "Play all": the music player takes it from there.
	document.getElementById("box-play").addEventListener("click", () => document.dispatchEvent(new CustomEvent("music:queue", { detail: { box: openBoxId() } })));
	document.getElementById("shelf-play-all").addEventListener("click", () => document.dispatchEvent(new CustomEvent("music:queue", { detail: {} })));
	// New note: the Notepad, and the note goes into this box when it's saved.
	document.getElementById("box-new-note").addEventListener("click", () => {
		const id = openBoxId();
		if (id) import("./composer/composer.js").then((m) => m.openEditor(null, { box: id }));
	});
	document.getElementById("box-pin").addEventListener("click", async () => {
		const box = findBox(openBoxId());
		if (!box) return;
		const pinned = await togglePinBox(box);
		markDirty({ now: true });
		refreshShelf();
		toast(pinned ? "Pinned to the front of the shelf" : "Unpinned");
	});

	// Copy: the box's name and its cards' titles go to the clipboard, and the
	// box waits to be pasted on a canvas.
	document.getElementById("box-copy").addEventListener("click", async () => {
		const box = findBox(openBoxId());
		if (!box) return;
		const titles = boxNotes(box).map((n) => n.title || (n.article && n.article.title) || "").filter(Boolean);
		const text = [box.name, ...titles.map((t) => `- ${t}`)].join("\n");
		copyItem("box", box.id, text);
		try {
			await navigator.clipboard.writeText(text);
			toast("Copied");
		} catch (_) {
			toast("Copied to paste on a canvas");
		}
	});

	document.getElementById("box-rename").addEventListener("click", () => {
		const box = findBox(openBoxId());
		if (!box) return;
		const onSave = async (name, tag) => {
			await renameBox(findBox(box.id) || box, name);
			const now = findBox(box.id) || box;
			if ((now.tag || "") !== tag) await setBoxTag(now, tag);
			markDirty({ now: true });
			refreshShelf();
			toast("Box saved");
		};
		askBoxName({ title: "Rename Box", value: box.name, tag: box.tag || "", exceptId: box.id, save: "Save", onSave });
	});

	document.getElementById("box-delete").addEventListener("click", () => {
		const box = findBox(openBoxId());
		if (!box) return;
		if (!boxNotes(box).length) {
			showSheet({
				title: "Delete empty box?",
				text: `Delete “${box.name}”?`,
				actions: [
					{ label: "Delete box", style: "outline-danger", onClick: async () => {
						await deleteBox(box);
						markDirty({ now: true });
						go("shelf");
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
			history.back();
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
	});
}
