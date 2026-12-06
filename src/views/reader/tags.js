// Summary, tags and boxes.
//
// Under a card, before its metadata: the one-paragraph summary Gemini (or
// Firecrawl) wrote, a book's or film's plot, then the note's tags. A link card's type is
// its first tag and can't be removed. Tapping a tag searches for it. At the
// end of the metadata, the boxes on the shelf the card is in, and a button
// to add it to one.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { cardType, plotLabel } from "../../models/note.js";
import { boxesWith } from "../../models/shelf.js";
import { $ } from "../dom.js";
import { paintPrivate } from "../private-chip.js";
import { readerBoxes, readerSummary, readerTags } from "./elements.js";

export function fillSummary(n) {
	const text = (n.article ? n.article.summary : n.summary) || "";
	readerSummary.hidden = !text;
	$("#reader-summary-text").textContent = text;
	// A card opened afresh shows its summary, never a half-written edit.
	$("#reader-summary-text").hidden = false;
	$("#reader-summary-form").hidden = true;
	const plot = (n.article && n.article.plot) || "";
	$("#reader-plot").hidden = !plot;
	$("#reader-plot-text").textContent = plot;
	// A story has a plot; a non-fiction book has details.
	$("#reader-plot-name").textContent = plotLabel(n);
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
		// It searches as "type:audio", not as a tag.
		btn.dataset.typeSearch = type;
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
	// Only a "+": its name is for screen readers and the pointer's tip.
	addBtn.className = "tag__name tag__plus";
	addBtn.innerHTML = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-plus" /></svg>';
	addBtn.setAttribute("aria-label", "Add tag");
	addBtn.title = "Add tag";
	addBtn.dataset.tagAdd = "";
	add.append(addBtn);
	items.push(add);
	readerTags.replaceChildren(...items);
	// Adding or taking off a private tag turns the reader black or back at once.
	paintPrivate($("#reader"), $("#reader-private"), n);
}

export function fillBoxes(n) {
	const items = boxesWith(n.id).map((box) => {
		const li = document.createElement("li");
		li.className = "tag";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "tag__name";
		btn.innerHTML = '<svg class="icon tag__icon"><use href="#i-archive" /></svg>';
		btn.append(box.name);
		btn.title = `Open ${box.name}`;
		btn.dataset.boxOpen = box.id;
		li.append(btn);
		return li;
	});
	const add = document.createElement("li");
	add.className = "tag tag--add";
	const addBtn = document.createElement("button");
	addBtn.type = "button";
	addBtn.className = "tag__name";
	addBtn.className = "tag__name tag__plus";
	addBtn.innerHTML = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-plus" /></svg>';
	const boxName = items.length ? "Add to another box" : "Add to a box";
	addBtn.setAttribute("aria-label", boxName);
	addBtn.title = boxName;
	addBtn.dataset.boxAdd = "";
	add.append(addBtn);
	readerBoxes.replaceChildren(...items, add);
}

function tagButton(tag, text) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "tag__name";
	btn.append(text);
	btn.dataset.tagSearch = tag;
	return btn;
}
