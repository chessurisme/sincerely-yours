// A checkbox ticked on a card's face: on the cards (controllers/thread.js) and on a
// card looked at in Orbit's chat (controllers/orbit/chat.js).
import { report } from "../models/problems.js";
import { saveNoteChange } from "../models/note-commands.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { setCheckboxInMarkdown, sortChecklistMarkdown } from "../utils/markdown.js";
import { fillCard, relabelCard } from "../views/cards/card.js";
import { toast } from "../views/components/sheet.js";
import { markDirty } from "./sync.js";

/** Saves the tick. Resolves whether the card had to be drawn again (its ticked items moved down), or null when nothing was saved. */
export async function tickOnCard(checkbox) {
	const card = checkbox.closest(".card");
	const note = state.notes.find((n) => n.id === card.dataset.id);
	if (!note) return null;
	const ticked = setCheckboxInMarkdown(note.body, Number(checkbox.dataset.checkboxIndex), checkbox.checked);
	haptic("tap");
	let updated = {
		...note,
		body: note.sortChecked ? sortChecklistMarkdown(ticked) : ticked,
		updatedAt: new Date().toISOString(),
	};
	try {
		updated = await saveNoteChange(updated, { base: note });
	} catch (e) {
		report("A checkbox could not be saved", e, { part: "Saving" });
		fillCard(card, note);
		toast("The checkbox change was not saved. Please try again.");
		return null;
	}
	const moved = updated.body !== ticked;
	if (moved) fillCard(card, updated);
	else relabelCard(card, updated); // "2 of 5 done" for screen readers
	markDirty({ now: true });
	return moved;
}
