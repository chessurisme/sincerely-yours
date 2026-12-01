// The Trash page (#/trash): deleted cards wait here for TRASH_DAYS. A tap on
// a card offers to bring it back or delete it for good. Type "trash" in the
// search to open it (controllers/search.js).
import { gcFiles } from "../services/file-cleanup.js";
import { shortId } from "../models/note-links.js";
import { shortName } from "../models/on-this-day.js";
import { state } from "../models/state.js";
import { log } from "../models/telemetry.js";
import { daysLeft, deleteForever, emptyExpired, restoreFromTrash, TRASH_DAYS } from "../models/trash.js";
import { tileEl } from "../views/cards/card.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { layoutDay } from "../views/thread/masonry.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

const cards = $("#trash-cards");
const count = $("#trash-count");
let isOpen = false;

// Waits for the next frame: placing cards changes sizes, and doing that
// inside the resize report makes the browser warn of a loop.
let relayoutFrame = 0;
const relayout = new ResizeObserver(() => {
	if (!isOpen || relayoutFrame) return;
	relayoutFrame = requestAnimationFrame(() => {
		relayoutFrame = 0;
		const box = isOpen && cards.querySelector(".day__cards");
		if (box) layoutDay(box);
	});
});

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Draws the Trash page. */
export function renderTrash() {
	isOpen = true;
	relayout.disconnect();
	const list = state.trash;
	count.textContent = list.length ? `${plural(list.length, "card")} · deleted for good after ${TRASH_DAYS} days` : "";
	$("#trash-restore-all").hidden = !list.length;
	$("#trash-empty").hidden = !list.length;
	cards.replaceChildren();
	if (!list.length) {
		cards.innerHTML = `<div class="box__empty trash__empty"><svg class="icon trash__empty-icon" aria-hidden="true"><use href="#i-trash" /></svg><p>The Trash is empty. Cards you delete wait here for ${TRASH_DAYS} days, so you can bring them back.</p></div>`;
		return;
	}
	const box = document.createElement("div");
	box.className = "day__cards";
	for (const entry of list) {
		const tile = tileEl(entry.note);
		tile.classList.add("tile--trashed");
		const left = daysLeft(entry);
		const badge = document.createElement("span");
		badge.className = `trash__badge${left <= 3 ? " trash__badge--soon" : ""}`;
		badge.textContent = left === 0 ? "Goes today" : `${plural(left, "day")} left`;
		tile.prepend(badge);
		tile.querySelector(".card")?.setAttribute("aria-label", `${shortName(entry.note) || "Card"}, in the Trash. ${badge.textContent}. Tap to restore or delete.`);
		box.append(tile);
		relayout.observe(tile);
	}
	cards.append(box);
	relayout.observe(cards);
	requestAnimationFrame(() => {
		layoutDay(box);
		requestAnimationFrame(() => box.classList.add("day__cards--live"));
	});
}

export function closeTrash() {
	isOpen = false;
	relayout.disconnect();
}

/** After the trash changed: the thread, Drive and this page. */
function changed() {
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	if (isOpen) renderTrash();
}

async function restore(ids) {
	const n = await restoreFromTrash(ids);
	log("Trash", `${plural(n, "card")} restored`);
	changed();
	toast(n === 1 ? "Card is back on your notes" : `${n} cards are back on your notes`);
}

function confirmForever(ids, { all = false } = {}) {
	const n = ids.length;
	showSheet({
		tone: "danger",
		title: all ? "Empty Trash" : "Delete Forever",
		text: `${n === 1 ? "This card" : `These ${n} cards`} will be gone from every device. For a while after, Bring back deleted cards can still find ${n === 1 ? "it" : "them"} in this device's daily copies and on Google Drive.`,
		actions: [
			{
				label: all ? "Yes, empty the Trash" : "Yes, delete forever",
				style: "ghost",
				onClick: async () => {
					const gone = await deleteForever(ids);
					log("Trash", `${plural(gone, "card")} deleted for good`, { level: "warn" });
					changed();
					gcFiles();
					toast(`${plural(gone, "card")} deleted for good`);
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

function onTap(e) {
	const tile = e.target.closest(".tile");
	if (!tile) return;
	e.preventDefault();
	e.stopPropagation();
	const entry = state.trash.find((x) => x.note.id === tile.dataset.id);
	if (!entry) return;
	const left = daysLeft(entry);
	showSheet({
		title: shortName(entry.note) || "This card",
		text: `In the Trash since ${new Date(entry.trashedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}. ${left === 0 ? "It goes for good today." : `It goes for good in ${plural(left, "day")}.`}`,
		actions: [
			{ label: "Restore", style: "dark", onClick: () => restore([entry.note.id]) },
			{ label: "Delete forever", style: "outline-danger", onClick: () => confirmForever([entry.note.id]) },
			{ label: "Cancel", style: "white" },
		],
	});
	log("Trash", `Opened card ${shortId(entry.note)}`);
}

export function initTrash() {
	cards.addEventListener("click", onTap, true);
	cards.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && e.target.closest(".tile")) onTap(e);
	});
	$("#trash-restore-all").addEventListener("click", () => restore(state.trash.map((e) => e.note.id)));
	$("#trash-empty").addEventListener("click", () => confirmForever(state.trash.map((e) => e.note.id), { all: true }));
	// Cards deleted from the Trash, or before it: the daily copies and Google Drive (controllers/bring-back.js).
	$("#trash-bring-back").addEventListener("click", () => import("./bring-back.js").then((m) => m.openBringBack()));
	// Cards past their days go for good: at start, and once a day while open.
	const sweep = async () => {
		const n = await emptyExpired();
		if (!n) return;
		log("Trash", `${plural(n, "card")} older than ${TRASH_DAYS} days deleted for good`);
		markDirty();
		gcFiles();
		if (isOpen) renderTrash();
	};
	setTimeout(sweep, 5000);
	setInterval(sweep, 6 * 60 * 60 * 1000);
}
