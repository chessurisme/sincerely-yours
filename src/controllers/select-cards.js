// Picking many cards at once: "Select Cards" in a card's long-press menu
// starts it with that card picked; then a tap picks or unpicks a card
// instead of opening it. A bar at the foot says how many, and puts them in a
// box, tags them or deletes them together. Done (×) or Escape stops.
import { childrenOf } from "../models/child-cards.js";
import { db } from "../models/db.js";
import { selection } from "../models/selection.js";
import { addCards, findBox } from "../models/shelf.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { moveToTrash, TRASH_DAYS } from "../models/trash.js";
import { normalizeTags } from "../models/tags.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { thread } from "../views/elements.js";
import { boxCards, refreshShelf } from "../views/shelf.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

const bar = $("#select-bar");
const count = $("#select-count");

/** Marks the picked cards on screen and keeps the bar's count right. */
export function paintSelection() {
	document.documentElement.classList.toggle("is-selecting", selection.active);
	for (const tile of document.querySelectorAll(".tile[data-id]")) tile.classList.toggle("tile--selected", selection.active && selection.ids.has(tile.dataset.id));
	bar.hidden = !selection.active;
	const n = selection.ids.size;
	count.textContent = `${n} selected`;
	for (const b of bar.querySelectorAll("[data-select-action]")) b.disabled = !n;
}

export function startSelecting(noteId) {
	selection.active = true;
	selection.ids = new Set(noteId ? [noteId] : []);
	paintSelection();
}

export function stopSelecting() {
	selection.active = false;
	selection.ids.clear();
	paintSelection();
}

const picked = () => state.notes.filter((n) => selection.ids.has(n.id));

function onTap(e) {
	if (!selection.active) return;
	const tile = e.target.closest(".tile[data-id]");
	if (!tile) return;
	// A tap picks the card; it doesn't open it, tick a box or follow a link.
	e.preventDefault();
	e.stopImmediatePropagation();
	const id = tile.dataset.id;
	if (selection.ids.has(id)) selection.ids.delete(id);
	else selection.ids.add(id);
	paintSelection();
}

function chooseBox() {
	const notes = picked();
	const list = document.createElement("ul");
	list.className = "rows box-pick";
	for (const box of state.boxes) {
		const li = document.createElement("li");
		const btn = document.createElement("button");
		btn.className = "row box-pick__row";
		btn.type = "button";
		btn.dataset.pick = box.id;
		btn.innerHTML = `<svg class="icon icon--16"><use href="#i-archive" /></svg><span class="row__label"></span>`;
		btn.querySelector(".row__label").textContent = box.name;
		li.append(btn);
		list.append(li);
	}
	list.addEventListener("click", async (e) => {
		const box = findBox(e.target.closest("[data-pick]")?.dataset.pick);
		if (!box) return;
		const added = await addCards(box, notes.map((n) => n.id));
		markDirty({ now: true });
		refreshShelf();
		toast(added ? `${added} card${added === 1 ? "" : "s"} added to ${box.name}` : `They're all in ${box.name} already`);
		stopSelecting();
		hideSheet();
	});
	showSheet({
		title: `Add ${notes.length} card${notes.length === 1 ? "" : "s"} to a box`,
		text: state.boxes.length ? "" : "You have no boxes yet. Make one on the Shelf first.",
		content: list,
		actions: [{ label: "Cancel", style: "white" }],
	});
}

function addTag() {
	const notes = picked();
	const wrap = document.createElement("div");
	wrap.className = "box-name";
	const input = document.createElement("input");
	input.className = "name-input";
	input.type = "text";
	input.placeholder = "Tag, like travel";
	input.autocomplete = "off";
	input.setAttribute("aria-label", "Tag to add");
	wrap.append(input);
	const save = async () => {
		const tag = normalizeTags([input.value.replace(/^#/, "")])[0];
		if (!tag) return toast("Type a tag first");
		const now = new Date().toISOString();
		let changed = 0;
		const before = new Map(state.notes.map((note) => [note.id, note]));
		const next = state.notes.map((n) => {
			if (!selection.ids.has(n.id) || (n.tags || []).includes(tag)) return n;
			changed++;
			return { ...n, tags: normalizeTags([...(n.tags || []), tag]), updatedAt: now };
		});
		await db.commit({ put: next.filter((n) => selection.ids.has(n.id)).map((note) => ({ note, base: before.get(note.id) })) });
		state.notes = await db.allNotes();
		markDirty({ now: true });
		stopSelecting();
		renderThread({ keepScroll: true });
		toast(changed ? `Tagged ${changed} card${changed === 1 ? "" : "s"} #${tag}` : `They all have #${tag} already`);
	};
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			document.querySelector("#sheet .btn--dark")?.click();
		}
	});
	showSheet({
		title: `Tag ${notes.length} card${notes.length === 1 ? "" : "s"}`,
		content: wrap,
		actions: [
			{ label: "Add tag", style: "dark", onClick: save },
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => input.focus(), 50);
}

function deleteMany() {
	const notes = picked();
	const n = notes.length;
	// Picked cards with notes on them that weren't picked: ask about those notes,
	// as deleting one card does (controllers/child-cards.js: askAboutNotes).
	const ids = new Set(notes.map((x) => x.id));
	const kids = notes.flatMap((x) => childrenOf(state.notes, x.id)).filter((c) => !ids.has(c.id));
	const trash = async (cards, { release = false } = {}) => {
		if (release) await (await import("./child-cards.js")).releaseCards(kids);
		await moveToTrash(cards);
		import("./share.js").then((m) => m.stopSharesOf(cards));
		log("Trash", `${cards.length} card${cards.length === 1 ? "" : "s"} moved to Trash`);
		stopSelecting();
		renderThread({ keepScroll: true });
		markDirty({ now: true });
		toast(`${cards.length} card${cards.length === 1 ? "" : "s"} moved to Trash`);
	};
	if (kids.length) {
		const k = `${kids.length} note${kids.length === 1 ? "" : "s"}`;
		showSheet({
			tone: "danger",
			title: `Move ${n} Card${n === 1 ? "" : "s"} to Trash`,
			text: `${n === 1 ? "This card has" : "These cards have"} ${k} on them. Keep them as cards of their own, or send them to the Trash too? You can bring back anything in the Trash for ${TRASH_DAYS} days.`,
			actions: [
				{ label: `Keep ${k} as cards`, style: "dark", onClick: () => trash(notes, { release: true }) },
				{ label: `Delete ${k} too`, style: "ghost", onClick: () => trash([...notes, ...kids]) },
				{ label: "Cancel", style: "white" },
			],
		});
		return;
	}
	showSheet({
		tone: "danger",
		title: `Move ${n} Card${n === 1 ? "" : "s"} to Trash`,
		text: `${n === 1 ? "This card goes" : `These ${n} cards go`} to the Trash. You can bring ${n === 1 ? "it" : "them"} back for ${TRASH_DAYS} days. Type “trash” in the search to find ${n === 1 ? "it" : "them"}.`,
		actions: [
			{
				label: `Yes, move ${n === 1 ? "it" : "them"} to Trash`,
				style: "ghost",
				onClick: () => trash(notes),
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

export function initSelectCards() {
	// Before the cards' own tap handling (controllers/thread.js), so a tap only picks.
	for (const root of [thread, boxCards]) root.addEventListener("click", onTap, true);
	$("#select-cancel").addEventListener("click", stopSelecting);
	bar.addEventListener("click", (e) => {
		const act = e.target.closest("[data-select-action]")?.dataset.selectAction;
		if (!act || !selection.ids.size) return;
		if (act === "box") chooseBox();
		if (act === "tag") addTag();
		if (act === "delete") deleteMany();
	});
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && selection.active && document.getElementById("sheet").hidden) stopSelecting();
	});
	// Leaving home and the shelf ends it.
	window.addEventListener("hashchange", () => {
		if (selection.active && !/^#?\/?(shelf(\/.*)?)?$/.test(location.hash)) stopSelecting();
	});
	// Cards drawn again (a sync, a search) keep their marks.
	new MutationObserver(() => selection.active && paintSelection()).observe(document.getElementById("thread-inner"), { childList: true });
}
