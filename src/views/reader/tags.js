// Summary and tags.
//
// Under a card, before its metadata: the summary Gemini (or
// Firecrawl) wrote, one sentence and its points (models/summary.js), a book's or film's plot, then the note's tags. A link card's type is
// its first tag and can't be removed. Tapping a tag searches for it.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { cardType, plotLabel } from "../../models/note.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { labelCheckbox } from "../cards/card.js";
import { mediaFile } from "../../models/hearing.js";
import { findTimecodes } from "../../utils/timecodes.js";
import { $ } from "../dom.js";
import { paintPrivate } from "../private-chip.js";
import { readerSummary, readerTags } from "./elements.js";

// Nothing in a summary may load from outside: its words can come from a web page.
const LOADS = "img, picture, video, audio, source, iframe, svg image";

/** "Price: ₱250": the label in bold, so a list can be read at a glance. */
function boldLabel(li) {
	const words = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
	let first = words.nextNode();
	while (first && (!first.data.trim() || first.parentElement.matches("button"))) first = words.nextNode();
	const label = /^\s*[^:\n]{1,40}:(?=\s)/.exec(first?.data || "");
	// Bold already, or a link: left as it is.
	if (!label || first.parentElement.closest("strong, b, a, code")) return;
	const rest = first.splitText(label[0].length);
	const strong = document.createElement("strong");
	rest.before(strong);
	strong.append(first);
}

/** A point's time ("2:15 Garlic goes in") as a button that plays the card's recording or video from there. */
function timeButton(li, file) {
	const words = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
	let first = words.nextNode();
	while (first && !first.data.trim()) first = words.nextNode();
	const [time] = findTimecodes(first?.data);
	if (!time || first.data.slice(0, time.index).trim() || first.parentElement.closest("a, code")) return;
	// Past the end: a time the AI got wrong, left as words.
	if (file.duration && time.seconds > file.duration) return;
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "reader__summary-time";
	btn.dataset.summaryTime = String(time.seconds);
	btn.textContent = time.text;
	btn.title = `Play from ${time.text}`;
	btn.setAttribute("aria-label", btn.title);
	first.data = first.data.slice(time.index + time.length);
	first.before(btn);
}

/** A summary drawn, its boxes ready to tick (controllers/reader/summary-edit.js). Built in a template, where nothing loads. */
function summaryParts(text, file) {
	const t = document.createElement("template");
	t.innerHTML = markdownToCardHTML(text);
	t.content.querySelectorAll(LOADS).forEach((x) => x.remove());
	// A box in a table stays as it is: only a list's boxes are counted (utils/markdown.js: setCheckboxInMarkdown).
	[...t.content.querySelectorAll('input[type="checkbox"]')].filter((box) => !box.closest("table")).forEach((box, i) => {
		box.disabled = false;
		box.dataset.summaryBox = String(i);
		labelCheckbox(box);
	});
	t.content.querySelectorAll("li").forEach((li) => {
		if (file) timeButton(li, file);
		boldLabel(li);
	});
	return t.content;
}

export function fillSummary(n) {
	const text = (n.article ? n.article.summary : n.summary) || "";
	readerSummary.hidden = !text;
	$("#reader-summary-text").replaceChildren(text ? summaryParts(text, mediaFile(n)) : "");
	$("#reader-summary-edit").hidden = false;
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

function tagButton(tag, text) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "tag__name";
	btn.append(text);
	btn.dataset.tagSearch = tag;
	return btn;
}
