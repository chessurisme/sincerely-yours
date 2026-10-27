// The shelf: making, naming, searching and deleting boxes, and putting
// cards in them (from the long-press menu's "Add to Box").
import { boxesWith, boxNameTaken, cleanBoxName, createBox, deleteBox, findBox, MAX_BOX_NAME, renameBox, toggleCard } from "../models/shelf.js";
import { state } from "../models/state.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { lift } from "../views/lift-menu.js";
import { boxCards, openBoxId, refreshShelf, renderShelf, shelfGrid, shelfSearch } from "../views/shelf.js";
import { go } from "./router.js";
import { markDirty } from "./sync.js";

/** A sheet that asks for a box's name; `onSave(name)` runs once it is fine. */
function askBoxName({ title, value = "", exceptId = "", save, onSave }) {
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
		await onSave(name);
	};
	input.addEventListener("keydown", (e) => {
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

function newBox({ thenAdd } = {}) {
	const onSave = async (name) => {
		const box = await createBox(name);
		if (thenAdd) await toggleCard(box, thenAdd.id);
		markDirty({ now: true });
		refreshShelf();
		toast(thenAdd ? `Added to ${box.name}` : `${box.name} is on your shelf`);
	};
	askBoxName({ title: "New Box", save: "Make box", onSave });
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
	shelfSearch.addEventListener("input", renderShelf);
	shelfSearch.addEventListener("keydown", (e) => {
		if (e.key === "Enter") shelfSearch.blur();
	});
	shelfGrid.addEventListener("click", (e) => {
		const box = e.target.closest("[data-box]");
		if (box) go(`shelf/${box.dataset.box}`);
	});
	document.getElementById("box-new").addEventListener("click", () => newBox());

	document.getElementById("box-rename").addEventListener("click", () => {
		const box = findBox(openBoxId());
		if (!box) return;
		const onSave = async (name) => {
			await renameBox(findBox(box.id) || box, name);
			markDirty({ now: true });
			refreshShelf();
			toast("Box renamed");
		};
		askBoxName({ title: "Rename Box", value: box.name, exceptId: box.id, save: "Save", onSave });
	});

	document.getElementById("box-delete").addEventListener("click", () => {
		const box = findBox(openBoxId());
		if (!box) return;
		showSheet({
			tone: "danger",
			title: "Delete Box",
			text: `Delete “${box.name}”? The cards in it stay in your notes.`,
			actions: [
				{
					label: "Yes, delete box",
					style: "ghost",
					onClick: async () => {
						await deleteBox(box);
						markDirty({ now: true });
						history.back();
						toast("Box deleted");
					},
				},
				{ label: "Cancel", style: "white" },
			],
		});
	});

	// A tap on a card in a box reads it; a long press opens the card menu (controllers/lift-menu.js).
	boxCards.addEventListener("click", (e) => {
		const tile = e.target.closest(".tile");
		if (tile && lift.hidden) go(`note/${tile.dataset.id}`);
	});
	boxCards.addEventListener("keydown", (e) => {
		const card = e.target.closest(".card");
		if (card && e.key === "Enter") {
			e.preventDefault();
			go(`note/${card.dataset.id}`);
		}
	});
}
