// The sheet that makes an Index, or a section in one.
import { aboutName, cleanIndexName, MAX_INDEX_NAME, MAX_INDEX_NOTE } from "../models/index-rules.js";
import { addToIndex, changeIndex, createIndex } from "../models/indexes.js";
import { shortName } from "../models/on-this-day.js";
import { state } from "../models/state.js";
import { haptic } from "../utils/haptics.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { checkIndexes } from "./index-watch.js";
import { openBranch } from "./index-tree.js";
import { go } from "./route.js";
import { markDirty } from "./sync.js";
import { el, noteById, redraw } from "./index-parts.js";

/**
 * Makes an Index once the person says so: a name, the cards it points to, and
 * whether new cards about the same topic join it on their own. `from` starts it
 * from a topic ({ name, about, noteIds, follow }: an idea, or a theme found on
 * Cards), each card ticked and free to untick; `withNotes` starts it with cards.
 */
export function openCreate({ from: suggestion = null, withNotes = [], parent = null, parentPath = "", onDone = null } = {}) {
	const wrap = el("div", "index-create");
	const nameLabel = el("label", "index-create__field");
	nameLabel.append(el("span", "index-create__label", "Name"));
	const name = el("input", "name-input index-create__name");
	Object.assign(name, { type: "text", maxLength: MAX_INDEX_NAME, autocomplete: "off", enterKeyHint: "done", placeholder: parent ? "Section name" : "Index name", value: suggestion?.name || "" });
	nameLabel.append(name);
	const noteLabel = el("label", "index-create__field");
	noteLabel.append(el("span", "index-create__label", "What it's for (optional)"));
	const note = el("textarea", "name-input index-create__note");
	Object.assign(note, { rows: 2, maxLength: MAX_INDEX_NOTE, placeholder: "A few words for later" });
	noteLabel.append(note);
	wrap.append(nameLabel, noteLabel);

	let follow = null;
	const picked = new Set(suggestion ? suggestion.noteIds : withNotes.map((n) => n.id));
	if (suggestion?.about) {
		const row = el("div", "index-create__follow");
		const words = el("span", "index-create__follow-text");
		words.append(el("strong", "", "Smart Indexer"), el("span", "", `Add new cards about ${aboutName(suggestion.about, state.boxes)} from now on. You can take any out.`));
		follow = el("button", "toggle");
		follow.type = "button";
		follow.setAttribute("role", "switch");
		follow.setAttribute("aria-checked", String(!!suggestion.follow));
		follow.setAttribute("aria-label", "Smart Indexer: add new cards from now on");
		follow.append(el("span", "toggle__knob"));
		follow.addEventListener("click", () => follow.setAttribute("aria-checked", String(follow.getAttribute("aria-checked") !== "true")));
		row.append(words, follow);
		wrap.append(row);
	}
	if (suggestion) {
		const byId = noteById();
		const count = el("p", "index-create__count");
		const paint = () => (count.textContent = `${picked.size} of ${suggestion.noteIds.length} cards picked`);
		const ul = el("ul", "index-create__cards");
		for (const id of suggestion.noteIds) {
			const n = byId.get(id);
			if (!n) continue;
			const li = el("li");
			const lab = el("label", "index-create__card");
			const box = el("input");
			box.type = "checkbox";
			box.checked = true;
			box.addEventListener("change", () => {
				if (box.checked) picked.add(id);
				else picked.delete(id);
				paint();
			});
			lab.append(box, el("span", "", shortName(n)));
			li.append(lab);
			ul.append(li);
		}
		paint();
		wrap.append(count, ul);
	}

	const submit = async () => {
		const clean = cleanIndexName(name.value);
		if (!clean) {
			toast(`Give the ${parent ? "section" : "Index"} a name first`);
			name.focus();
			return;
		}
		hideSheet(false, true);
		const index = await createIndex({ name: clean, about: suggestion?.about || null, follow: follow ? follow.getAttribute("aria-checked") === "true" : false, noteIds: (suggestion ? suggestion.noteIds : [...picked]).filter((id) => picked.has(id)) });
		const text = note.value.trim();
		if (text) await changeIndex(index.id, (x) => ({ ...x, note: text.slice(0, MAX_INDEX_NOTE) }));
		haptic("success");
		markDirty({ now: true });
		checkIndexes();
		// A section goes inside its parent and shows open where it was made; a new Index opens on its own page.
		if (parent) {
			await addToIndex(parent.id, "index", index.id);
			openBranch(parentPath);
			openBranch(`${parentPath}/${index.id}`);
			toast(`Added the ${index.name} section to ${parent.name}`);
			redraw();
		} else {
			toast(`Made the ${index.name} Index`);
			// Cards picked elsewhere stay in front; an Index made on its own opens.
			if (!withNotes.length) go(`index/${index.id}`);
		}
		onDone?.();
	};
	name.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			submit();
		}
	});
	showSheet({
		title: suggestion ? "Make this Index" : parent ? `New section in ${parent.name}` : "New Index",
		text: suggestion ? "Pick the cards it points to. They stay where they are: in their tags and other Indexes." : parent ? "A section is an Index inside another. It can hold cards and more sections." : withNotes.length ? `It starts with ${withNotes.length === 1 ? "this card" : `these ${withNotes.length} cards`}. Cards stay where they are.` : "A list that points to your cards, like a table of contents.",
		content: wrap,
		actions: [
			{ label: parent ? "Add section" : "Create Index", style: "dark", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => name.focus(), 350);
}
