// Settings > Data > Delete All Cards: the type-to-confirm sheet and the wipe.
// Loaded on first tap, since it is not needed to open the app.
import { gcFiles } from "../../services/file-cleanup.js";
import { state } from "../../models/state.js";
import { log } from "../../models/telemetry.js";
import { deleteForever, moveToTrash } from "../../models/trash.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

// Wiping every card cannot be undone, so the button stays locked until this
// phrase is typed. Case and extra spaces don't matter.
const PHRASE = "delete all cards";

/** Removes every card and everything in the Trash for good, on every device. */
async function deleteAllCards() {
	const ids = [...state.notes.map((n) => n.id), ...state.trash.map((e) => e.note.id)];
	if (state.notes.length) await moveToTrash(state.notes);
	await deleteForever(ids);
	log("Trash", `${ids.length} card${ids.length === 1 ? "" : "s"} deleted for good (Delete All Cards)`, { level: "warn" });
	renderThread();
	markDirty({ now: true });
	gcFiles();
	toast("All cards deleted.");
}

export function confirmDeleteAllCards() {
	if (!state.notes.length && !state.trash.length) {
		toast("There are no cards to delete.");
		return;
	}
	const content = document.createElement("div");
	const label = document.createElement("label");
	label.className = "sheet__text confirm-label";
	label.htmlFor = "delete-cards-input";
	const phrase = document.createElement("strong");
	phrase.textContent = "Delete all cards";
	label.append("To delete, type ", phrase, " below.");
	const input = document.createElement("input");
	input.id = "delete-cards-input";
	input.className = "confirm-input";
	input.type = "text";
	input.autocomplete = "off";
	input.autocapitalize = "off";
	input.spellcheck = false;
	input.placeholder = "Delete all cards";
	const go = document.createElement("button");
	go.type = "button";
	go.className = "btn btn--ghost";
	go.textContent = "Delete all cards";
	go.disabled = true;
	const typed = () => input.value.trim().replace(/\s+/g, " ").toLowerCase() === PHRASE;
	input.addEventListener("input", () => {
		go.disabled = !typed();
	});
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && typed()) go.click();
	});
	go.addEventListener("click", async () => {
		if (!typed()) return;
		go.disabled = true;
		hideSheet();
		try {
			await deleteAllCards();
		} catch (e) {
			toast("Could not delete all cards. Try again.");
		}
	});
	content.append(label, input, go);
	showSheet({
		tone: "danger",
		title: "Delete All Cards",
		text: "Every card, and everything in the Trash, will be gone for good on every device. This cannot be undone. Download your data first if you want a copy.",
		content,
	});
	requestAnimationFrame(() => input.focus({ preventScroll: true }));
}
