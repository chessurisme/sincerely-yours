// Summary and tags.
//
// Under a card, before its metadata: the one-paragraph summary Gemini (or
// Firecrawl) wrote, a book's or film's plot, then the note's tags. A link card's type is
// its first tag and can't be removed. Tapping a tag searches for it.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { $ } from "../dom.js";
import { readerSummary, readerTags } from "./elements.js";

export function fillSummary(n) {
	const text = (n.article && n.article.summary) || "";
	readerSummary.hidden = !text;
	$("#reader-summary-text").textContent = text;
	const plot = (n.article && n.article.plot) || "";
	$("#reader-plot").hidden = !plot;
	$("#reader-plot-text").textContent = plot;
}

export function fillTags(n) {
	const items = [];
	const type = cardType(n);
	if (type) {
		const li = document.createElement("li");
		li.className = "tag tag--type";
		const btn = tagButton(type, TYPE_LABEL[type]);
		btn.insertAdjacentHTML("afterbegin", typeIcon(type, "tag__icon"));
		btn.title = "This card's type";
		li.append(btn);
		items.push(li);
	}
	for (const t of n.tags || []) {
		const li = document.createElement("li");
		li.className = "tag";
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "tag__remove";
		remove.setAttribute("aria-label", `Remove the tag ${t}`);
		remove.innerHTML = '<svg class="icon icon--12"><use href="#i-x" /></svg>';
		remove.dataset.tagRemove = t;
		li.append(tagButton(t, `#${t}`), remove);
		items.push(li);
	}
	const add = document.createElement("li");
	add.className = "tag tag--add";
	const addBtn = document.createElement("button");
	addBtn.type = "button";
	addBtn.className = "tag__name";
	addBtn.innerHTML = '<svg class="icon icon--12"><use href="#i-plus" /></svg><span>Add tag</span>';
	addBtn.dataset.tagAdd = "";
	add.append(addBtn);
	items.push(add);
	readerTags.replaceChildren(...items);
}

function tagButton(tag, text) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "tag__name";
	btn.append(text);
	btn.dataset.tagSearch = tag;
	return btn;
}
