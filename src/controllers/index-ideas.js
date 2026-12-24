// Ideas for new Indexes: one quiet line under the list, and the sheet it opens.
// Nothing is made until the person says yes.
import { aboutName } from "../models/index-rules.js";
import { createIndex, dismissSuggestion, waitingSuggestions } from "../models/indexes.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { checkIndexes } from "./index-watch.js";
import { markDirty } from "./sync.js";
import { openCreate } from "./index-create.js";
import { el, plural, sprite } from "./index-parts.js";

/** One quiet line under the list: "3 ideas for new Indexes". The ideas themselves wait in a sheet. */
export function ideasLineEl(ideas, drawList) {
	const btn = el("button", "index-ideas-line");
	btn.type = "button";
	btn.innerHTML = `${sprite("sparkles")}<span></span>`;
	btn.querySelector("span").textContent = `${plural(ideas.length, "idea")} for ${ideas.length === 1 ? "a new Index" : "new Indexes"}`;
	btn.setAttribute("aria-haspopup", "dialog");
	btn.addEventListener("click", () => openIdeas(drawList));
	return btn;
}

/** The ideas, a row each: Make it, change it first, or say no for good. */
function openIdeas(drawList) {
	const ul = el("ul", "index-ideas");
	const draw = () => {
		const ideas = waitingSuggestions();
		ul.replaceChildren(...ideas.map(ideaEl));
		return ideas.length;
	};
	const settled = () => {
		markDirty({ now: true });
		checkIndexes();
		drawList();
		if (!draw()) hideSheet();
		else ul.querySelector("button")?.focus({ preventScroll: true });
	};
	const ideaEl = (s) => {
		const li = el("li", "index-idea");
		const text = el("div", "index-idea__text");
		text.append(el("span", "index-idea__name", s.name), el("span", "index-idea__meta", `${plural(s.noteIds.length, "card")} tagged ${aboutName(s.about, state.boxes)}`));
		const button = (cls, label, name, run) => {
			const b = el("button", cls, label);
			b.type = "button";
			b.setAttribute("aria-label", name);
			b.addEventListener("click", run);
			return b;
		};
		const make = button("page__btn", "Make", `Make the ${s.name} Index`, async () => {
			await createIndex({ name: s.name, about: s.about, follow: true, noteIds: s.noteIds });
			haptic("success");
			settled();
			toast(`Made the ${s.name} Index`);
		});
		const edit = button("index-idea__btn", "Edit", `Edit ${s.name} first`, () => openCreate({ from: { ...s, follow: true } }));
		const no = button("index-idea__btn index-idea__no", "", `No Index for ${s.name}`, async () => {
			await dismissSuggestion(s.key);
			settled();
			toast("Okay. It won't be suggested again.");
		});
		no.innerHTML = sprite("x");
		no.title = "Don't suggest this";
		li.append(text, edit, make, no);
		return li;
	};
	draw();
	showSheet({ title: "Ideas for new Indexes", text: "Tags you use a lot. Make adds the cards now, and new ones as you save them.", content: ul, actions: [{ label: "Done", style: "dark" }] });
}
