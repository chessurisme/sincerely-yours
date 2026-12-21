// "Why did you save this?", asked once a link is saved: words of your own
// stay with you longer than words you only kept. It is a button on the toast,
// so leaving it alone is the skip. The answer is a card on the link's card
// (models/child-cards.js), so it is searched, synced and edited like any
// other, and Surprise Me says it back when the link comes round again.
// Loaded when a link is saved, not with the app.
import { childrenOf, isChild } from "../models/child-cards.js";
import { WHY_TITLE, whyOf } from "../models/save-why.js";
import { state } from "../models/state.js";
import { cardLink } from "../services/link-cards/links.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { writeCardOn } from "./child-cards.js";

function whySheet(id) {
	const wrap = document.createElement("div");
	wrap.className = "rename-form";
	const label = Object.assign(document.createElement("label"), { htmlFor: "why-input", className: "sr-only", textContent: "Why did you save this?" });
	const input = Object.assign(document.createElement("input"), { id: "why-input", className: "rename-form__input", type: "text", maxLength: 500, placeholder: "It made me think of…", autocomplete: "off" });
	wrap.append(label, input);
	input.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		wrap.closest(".sheet")?.querySelector(".sheet__actions .btn")?.click();
	});
	const save = async () => {
		const words = input.value.trim();
		if (!words) return;
		const saved = await writeCardOn(id, `# ${WHY_TITLE}\n\n${words}`);
		if (!saved) toast("This card isn't here anymore, so the reason wasn't kept.", 5000);
	};
	showSheet({
		title: "Why did you save this?",
		text: "A few words are enough. You'll see them when this comes back to you.",
		content: wrap,
		actions: [
			{ label: "Save", style: "dark", onClick: save },
			{ label: "Skip", style: "outline" },
		],
	});
	requestAnimationFrame(() => input.focus());
}

/** Whether to ask about a card: a link (or a post) of its own, not asked about yet. */
export function asksWhy(note) {
	return !!note && !isChild(note) && !!(note.article || cardLink(note.body || "")) && !whyOf(childrenOf(state.notes, note.id));
}

/** After a save: says `said`, with "Say why" beside it when the card is a link. */
export function offerWhy(id, said = "Saved to Cards") {
	const note = state.notes.find((n) => n.id === id);
	if (!note) return;
	if (!asksWhy(note)) return toast(said);
	toast(`${said}. Why this one?`, undefined, { label: "Say why", onClick: () => whySheet(id) });
}
