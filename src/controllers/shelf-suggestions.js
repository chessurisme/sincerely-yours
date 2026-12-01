// The Shelf search's suggestions: the same row of chips as Home's search
// (views/thread/search-suggest.js), with the kinds of card and the tags that
// are in the boxes, most used first. What's being typed narrows them, as on
// Home: "#…" asks for tags, "type:…" for kinds, any other word for both. A
// chip picked goes into the box as its words (`type:music`, `#travel`), which
// the Shelf search reads by the Cards search's own rules (models/shelf.js).
import { boxNotes } from "../models/shelf.js";
import { cardType } from "../models/note.js";
import { state } from "../models/state.js";
import { fillSuggestions, typePlural } from "../views/thread/search-suggest.js";
import { $ } from "../views/dom.js";

const MAX_TAGS = 14;
const panel = $("#shelf-suggest");
const wrap = $("#shelf-search-wrap");
const input = $("#shelf-search");

const kinds = new WeakMap();
const kindOf = (n) => {
	let t = kinds.get(n);
	if (t === undefined) kinds.set(n, (t = cardType(n)));
	return t;
};

/** The kinds and tags in the boxes, most used first. */
function inBoxes() {
	const types = new Map();
	const tags = new Map();
	const seen = new Set();
	for (const box of state.boxes) {
		for (const n of boxNotes(box)) {
			if (seen.has(n.id)) continue;
			seen.add(n.id);
			const t = kindOf(n);
			if (t) types.set(t, (types.get(t) || 0) + 1);
			for (const tag of n.tags || []) tags.set(tag, (tags.get(tag) || 0) + 1);
		}
	}
	const order = (m) => [...m.keys()].sort((a, b) => m.get(b) - m.get(a) || String(a).localeCompare(String(b)));
	return { types: order(types), tags: order(tags) };
}

/** The word being typed (the last one in the box), and what it asks for. */
function typing() {
	const word = /(\S*)$/.exec(input.value)[1];
	if (word.startsWith("#")) return { word, mode: "tags", q: word.slice(1).toLowerCase() };
	if (/^type:/i.test(word)) return { word, mode: "types", q: word.slice(5).toLowerCase() };
	return { word, mode: "both", q: word.toLowerCase() };
}

function update() {
	if (document.activeElement !== input && !panel.contains(document.activeElement)) {
		panel.hidden = true;
		return;
	}
	const { mode, q } = typing();
	const words = input.value.toLowerCase().split(/\s+/);
	const { types, tags } = inBoxes();
	const pickedType = words.some((w) => w.startsWith("type:") && w.length > 5 && w !== `type:${q}`);
	const showTypes = mode === "tags" || pickedType ? [] : types.filter((t) => !q || t.startsWith(q) || typePlural(t).toLowerCase().startsWith(q));
	const showTags = mode === "types" ? [] : tags.filter((t) => !words.includes(`#${t}`) && (!q || t.startsWith(q))).slice(0, MAX_TAGS);
	fillSuggestions(showTypes, showTags, [], [], { panel });
}

/** A chip picked: its words take the place of the one being typed. */
function pick(btn, onSearch) {
	const add = btn.dataset.suggestType ? `type:${btn.dataset.suggestType}` : btn.dataset.suggestTag ? `#${btn.dataset.suggestTag}` : "";
	if (!add) return;
	const { word } = typing();
	input.value = `${input.value.slice(0, input.value.length - word.length)}${add} `;
	onSearch();
	input.focus();
	update();
}

/** `onSearch` draws the shelf for what the box now says. */
export function initShelfSuggestions(onSearch) {
	input.addEventListener("focus", update);
	input.addEventListener("input", () => setTimeout(update));
	// A press on a chip keeps the box focused, so the row stays while it's picked.
	panel.addEventListener("pointerdown", (e) => e.preventDefault());
	panel.addEventListener("click", (e) => {
		const btn = e.target.closest(".suggest-chip");
		if (btn) pick(btn, onSearch);
	});
	wrap.addEventListener("focusout", (e) => {
		if (!wrap.contains(e.relatedTarget)) setTimeout(update);
	});
	// Down from the box goes into the chips, the arrows move along them, Escape closes them.
	wrap.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !panel.hidden) {
			e.stopPropagation();
			panel.hidden = true;
			input.focus();
			return;
		}
		const chips = [...panel.querySelectorAll(".suggest-chip")];
		if (!chips.length || panel.hidden) return;
		const i = chips.indexOf(document.activeElement);
		if (e.key === "ArrowDown" && e.target === input) {
			e.preventDefault();
			chips[0].focus();
		} else if (i >= 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
			e.preventDefault();
			chips[Math.max(0, Math.min(chips.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)))].focus();
		} else if (i >= 0 && e.key === "ArrowUp") {
			e.preventDefault();
			input.focus();
		}
	});
}
