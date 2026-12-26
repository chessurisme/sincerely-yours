// Settings > Data > Delete All Cards: the type-to-confirm sheet and the move.
// Loaded on first tap, since it is not needed to open the app.
//
// Every card goes to the Trash, not away for good: a delete reaches every
// device, and a whole journal once went this way by mistake. The Trash keeps
// them TRASH_DAYS days, a copy is downloaded first, and Undo is offered at once.
import { report } from "../../models/problems.js";
import { flushWrites } from "../../models/persistence.js";
import { state } from "../../models/state.js";
import { log } from "../../models/telemetry.js";
import { moveToTrash, restoreFromTrash, TRASH_DAYS } from "../../models/trash.js";
import { exportArchive } from "../../services/backup-archive.js";
import { dayKey } from "../../utils/dates.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

// Moving every card cannot be done by a slip, so the button stays locked until
// this phrase is typed. Case and extra spaces don't matter.
const PHRASE = "delete all cards";

/** Saves this device's recovery archive (cards, Trash and pictures) to Downloads. */
async function downloadCopy() {
	await flushWrites();
	const blob = await exportArchive();
	const url = URL.createObjectURL(blob);
	const a = Object.assign(document.createElement("a"), { href: url, download: `sincerely-yours-before-delete-${dayKey(new Date())}.zip` });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Moves every card to the Trash, then offers Undo. */
async function deleteAllCards() {
	const ids = state.notes.map((n) => n.id);
	await moveToTrash(state.notes);
	log("Trash", `${ids.length} card${ids.length === 1 ? "" : "s"} moved to the Trash (Delete All Cards)`, { level: "warn" });
	renderThread();
	markDirty({ now: true });
	showSheet({
		title: `${ids.length} card${ids.length === 1 ? " is" : "s are"} in the Trash`,
		text: `They stay there for ${TRASH_DAYS} days on every device, then go for good. You can bring them back from the Trash until then.`,
		actions: [
			{
				label: "Undo",
				style: "white",
				onClick: async () => {
					try {
						const back = await restoreFromTrash(ids);
						renderThread();
						markDirty({ now: true });
						toast(`${back} card${back === 1 ? " is" : "s are"} back`);
					} catch (e) {
						report("The deleted cards could not be brought back here", e, { part: "Trash" });
						toast(e.message || "They couldn't come back here. Open the Trash to restore them.", 5000);
					}
				},
			},
			{ label: "OK", style: "dark" },
		],
	});
}

/** The copy first; when this device can't make a whole one, ask before going on without it. */
async function copyThenDelete() {
	try {
		await downloadCopy();
	} catch (e) {
		report("A copy of your cards could not be saved before deleting", e, { part: "Export" });
		showSheet({
			tone: "danger",
			title: "The copy wasn't saved",
			text: `${e.message || "The download didn't work."} The cards would still go to the Trash for ${TRASH_DAYS} days.`,
			actions: [
				{ label: "Cancel", style: "dark" },
				{ label: "Delete without a copy", style: "ghost", onClick: () => deleteAllCards().catch(failed) },
			],
		});
		return;
	}
	await deleteAllCards();
}

function failed(e) {
	report("The cards could not all be moved to the Trash", e, { part: "Trash" });
	toast(e?.message || "Could not delete all cards. Try again.", 5000);
}

export function confirmDeleteAllCards() {
	if (!state.notes.length) {
		toast(state.trash.length ? "Every card is in the Trash already." : "There are no cards to delete.");
		return;
	}
	const content = document.createElement("div");
	const label = document.createElement("label");
	label.className = "sheet__text confirm-label";
	label.htmlFor = "delete-cards-input";
	const phrase = document.createElement("strong");
	phrase.textContent = "Delete all cards";
	label.append("To go on, type ", phrase, " below.");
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
	go.textContent = "Download a copy, then delete";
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
		await copyThenDelete().catch(failed);
	});
	content.append(label, input, go);
	showSheet({
		tone: "danger",
		title: "Delete All Cards",
		text: `All ${state.notes.length} cards move to the Trash on every device, and stay there for ${TRASH_DAYS} days before they go for good. A copy is saved to your Downloads first.`,
		content,
	});
	requestAnimationFrame(() => input.focus({ preventScroll: true }));
}
