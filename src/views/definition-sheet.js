// A word's definition, in a sheet (from the editor or a highlight).
import { state } from "../models/state.js";
import { definitionEl, lookUp } from "../services/dictionary.js";
import { isSheetOpen, showSheet } from "./components/sheet.js";
import { showLinkConfirm } from "./dialogs.js";

let defineAsk = 0;

export async function showDefinition(word) {
	if (!word) return;
	const ask = ++defineAsk;
	if (state.offline) {
		showSheet({ title: word, text: "You're offline. Connect to the internet to look words up." });
		return;
	}
	showSheet({ title: word, text: "Looking it up…" });
	const entry = await lookUp(word).catch(() => null);
	// Closed, or another word asked for, while this one was loading.
	if (ask !== defineAsk || !isSheetOpen()) return;
	if (!entry) {
		showSheet({ title: word, text: `No definition found for “${word}”.` });
		return;
	}
	showSheet({
		title: entry.word,
		content: definitionEl(entry),
		actions: [{ label: "More on Wiktionary", style: "outline", onClick: () => showLinkConfirm(entry.url) }],
	});
}
