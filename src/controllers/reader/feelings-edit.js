// Changing and searching a card's feelings from its metadata row
// (views/reader/feelings.js). What is set here is kept on the card as
// `feelings`, so it syncs; it wins over what the AI found.
import { MOODS, cleanEmotions, emotionNamed } from "../../config/emotions.js";
import { cardEmotions } from "../../models/feelings.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { readerMeta } from "../../views/reader/elements.js";
import { feelingsEl } from "../../views/reader/feelings.js";
import { go } from "../router.js";
import { searchHistory, showSearch } from "../search.js";
import { markDirty } from "../sync.js";
import { closeReader } from "./reader.js";

const ALL = Object.values(MOODS).flatMap((m) => m.words);

/** Puts the row back as the card now is. */
function redraw(n) {
	const row = readerMeta.querySelector(`[data-feelings-of="${CSS.escape(n.id)}"]`);
	if (row) row.replaceWith(feelingsEl(n));
}

/** Sets a card's feelings with `fn(current) -> next`, saves it, and redraws the row. */
async function setFeelings(id, fn) {
	const cur = state.notes.find((x) => x.id === id);
	if (!cur) return;
	const feelings = cleanEmotions(fn(cardEmotions(cur)));
	let updated = { ...cur, feelings, updatedAt: new Date().toISOString() };
	updated = await saveNoteChange(updated, { base: cur });
	markDirty();
	session.edited = true;
	if (session.note && session.note.id === id) session.note = updated;
	redraw(updated);
	window.dispatchEvent(new Event("sy-feelings"));
}

/** Back to the cards, searching for cards with this feeling. */
function searchFeeling(word) {
	const q = `mood:${word.replace(/\s+/g, "-")}`;
	closeReader();
	go("cards");
	searchHistory(q);
	showSearch(q);
}

/** The add-feeling field, in place of its button, with every feeling on the list to pick from. */
function openFeelingInput(n, li) {
	const input = document.createElement("input");
	input.className = "tag__input";
	input.type = "text";
	input.placeholder = "A feeling";
	input.setAttribute("aria-label", "Add a feeling");
	input.setAttribute("list", "feeling-suggestions");
	input.enterKeyHint = "done";
	let list = $("#feeling-suggestions");
	if (!list) {
		list = document.createElement("datalist");
		list.id = "feeling-suggestions";
		list.append(...ALL.map((w) => Object.assign(document.createElement("option"), { value: w })));
		document.body.append(list);
	}
	let done = false;
	const commit = async () => {
		const word = emotionNamed(input.value);
		if (!word) {
			if (input.value.trim()) toast("Pick a feeling from the list");
			return redraw(currentReaderNote() || n);
		}
		await setFeelings(n.id, (cur) => (cur.includes(word) ? cur : [...cur, word]));
	};
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			done = true;
			void commit();
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			done = true;
			redraw(currentReaderNote() || n);
		}
	});
	// Picking from the list on a phone fills the field without an Enter.
	input.addEventListener("change", () => {
		if (done || !emotionNamed(input.value)) return;
		done = true;
		void commit();
	});
	input.addEventListener("blur", () => {
		if (done) return;
		done = true;
		void commit();
	});
	li.replaceChildren(input);
	input.focus();
}

export function initReaderFeelings() {
	readerMeta.addEventListener("click", (e) => {
		const btn = e.target.closest(".reader__feelings button");
		const n = currentReaderNote();
		if (!btn || !n) return;
		if (btn.dataset.feelingRemove !== undefined) {
			const gone = btn.dataset.feelingRemove;
			void setFeelings(n.id, (cur) => cur.filter((x) => x !== gone));
		} else if (btn.dataset.feelingSearch !== undefined) searchFeeling(btn.dataset.feelingSearch);
		else if (btn.dataset.feelingAdd !== undefined) openFeelingInput(n, btn.parentElement);
	});
}
