// Adding, removing and searching a card's tags.
import { db } from "../../models/db.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { allTags, cleanTag, normalizeTags } from "../../models/tags.js";
import { fullDate } from "../../utils/format.js";
import { $ } from "../../views/dom.js";
import { readerMeta, readerTags } from "../../views/reader/elements.js";
import { fillTags } from "../../views/reader/tags.js";
import { go } from "../router.js";
import { searchHistory, showSearch } from "../search.js";
import { markDirty } from "../sync.js";
import { closeReader } from "./reader.js";

/** Change a note's tags with `fn(current) -> next`, save it, and show the result. */
async function setTags(id, fn) {
	const cur = state.notes.find((x) => x.id === id);
	if (!cur) return;
	const tags = normalizeTags(fn(cur.tags || []));
	const { tags: _old, ...rest } = cur;
	const updated = { ...rest, ...(tags.length ? { tags } : {}), updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((x) => (x.id === id ? updated : x));
	await db.putNote(updated);
	markDirty();
	session.edited = true;
	if (session.note && session.note.id === id) {
		session.note = updated;
		fillTags(updated);
		readerMeta.children[3].textContent = fullDate(updated.updatedAt);
	}
}

/** Every note with this tag: back to the notes, with "#tag" in the search box. */
function searchTag(tag) {
	searchFor(`#${tag.replace(/\s+/g, "-")}`);
}

/** Back to the notes with `q` in the search box. */
function searchFor(q) {
	closeReader();
	go("home");
	searchHistory(q);
	showSearch(q);
}

/** The add-tag field, in place of its button, with the tags already in use to pick from. */
function openTagInput(n, li) {
	const input = document.createElement("input");
	input.className = "tag__input";
	input.type = "text";
	input.placeholder = "New tag";
	input.setAttribute("aria-label", "New tag");
	input.setAttribute("list", "tag-suggestions");
	input.enterKeyHint = "done";
	input.autocapitalize = "none";
	$("#tag-suggestions").replaceChildren(...allTags().filter((t) => !(n.tags || []).includes(t)).slice(0, 50).map((t) => Object.assign(document.createElement("option"), { value: t })));
	let done = false;
	const commit = async (keepOpen) => {
		const tag = cleanTag(input.value.replace(/,/g, " "));
		input.value = "";
		if (tag) await setTags(n.id, (cur) => (cur.includes(tag) ? cur : [...cur, tag]));
		const again = keepOpen && tag && readerTags.querySelector(".tag--add");
		if (again) openTagInput(currentReaderNote() || n, again);
	};
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter" || e.key === ",") {
			e.preventDefault();
			done = true;
			commit(true);
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			done = true;
			fillTags(currentReaderNote() || n);
		}
	});
	input.addEventListener("blur", () => {
		if (done) return;
		done = true;
		if (input.value.trim()) commit(false);
		else fillTags(currentReaderNote() || n);
	});
	li.replaceChildren(input);
	input.focus();
}

export function initReaderTags() {
	readerTags.addEventListener("click", (e) => {
		const btn = e.target.closest("button");
		const n = currentReaderNote();
		if (!btn || !n) return;
		if (btn.dataset.tagRemove !== undefined) setTags(n.id, (cur) => cur.filter((x) => x !== btn.dataset.tagRemove));
		else if (btn.dataset.typeSearch !== undefined) searchFor(`type:${btn.dataset.typeSearch}`);
		else if (btn.dataset.tagSearch !== undefined) searchTag(btn.dataset.tagSearch);
		else if (btn.dataset.tagAdd !== undefined) openTagInput(n, btn.parentElement);
	});
}
