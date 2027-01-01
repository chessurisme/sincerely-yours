// The pieces an answer of Orbit's is built from: words, lists, code, callouts, buttons, a
// list of cards to add, and the box that waits for a yes. Everything the AI wrote is set as
// text, never as HTML. What the taps do: controllers/orbit/chat.js and offers.js.
import "../../styles/components/orbit-pieces.css";
import { noteType, TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { backLabel } from "../../models/come-back.js";
import { shortName } from "../../models/on-this-day.js";
import { answerBlocks, spans } from "../../models/orbit-answer.js";
import { mayAsk } from "../../models/orbit-words.js";
import { state } from "../../models/state.js";
import { dayShortLabel } from "../../utils/dates.js";

export const icon = (name, size = 24) => `<svg class="icon icon--${size}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

export function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

/** A button of the chat. `tone`: "main" (filled), "soft" or "danger"; `data` is what a tap finds on it. */
export function button(label, { tone = "soft", glyph = "", data = {}, disabled = false } = {}) {
	const b = el("button", `orbit-btn orbit-btn--${tone}`);
	b.type = "button";
	b.disabled = disabled;
	Object.assign(b.dataset, data);
	if (glyph) b.innerHTML = icon(glyph, 16);
	b.append(el("span", "", label));
	return b;
}

// ---- Words ----

/** Words fade in one after another; a long answer fades faster, so it never takes more than this. */
const FADE_MS = 2200;
const WORD_MS = 45;

/** Cuts the words under `box` into spans that fade in, in reading order; a code block or a picture comes in whole. */
function fadeWords(box) {
	const walk = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
		acceptNode: (n) => (n.nodeType === 3 ? (n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) : n.matches(".orbit-code, .icon") ? NodeFilter.FILTER_ACCEPT : n.parentElement?.closest(".orbit-code") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP),
	});
	const found = [];
	while (walk.nextNode()) if (!walk.currentNode.parentElement.closest(".orbit-code")) found.push(walk.currentNode);
	const steps = [];
	for (const n of found) {
		if (n.nodeType === 1) {
			n.classList.add("orbit-fade");
			steps.push(n);
			continue;
		}
		const words = n.data.split(/(?<=\s)(?=\S)/).map((w) => el("span", "orbit-fade", w));
		n.replaceWith(...words);
		steps.push(...words);
	}
	const gap = Math.min(WORD_MS, FADE_MS / Math.max(1, steps.length));
	steps.forEach((s, i) => (s.style.animationDelay = `${Math.round(i * gap)}ms`));
}

const TAG = { strong: "strong", em: "em", code: "code" };
function write(box, text, titles) {
	for (const s of spans(text, titles)) box.append(s.as ? el(TAG[s.as], "", s.text) : document.createTextNode(s.text));
	return box;
}

/** Code to copy: its language, a Copy button, and the code in a box that scrolls sideways. */
function codeEl({ lang, text }) {
	const box = el("div", "orbit-code");
	const head = el("div", "orbit-code__head");
	const copy = el("button", "orbit-code__copy");
	copy.type = "button";
	copy.dataset.do = "copy";
	copy.innerHTML = icon("copy", 16);
	copy.append(el("span", "", "Copy"));
	head.append(el("span", "", lang || "text"), copy);
	const pre = el("pre");
	pre.tabIndex = 0; // it may scroll: the keys have to reach it
	pre.setAttribute("aria-label", "Code");
	pre.append(el("code", "", text));
	box.append(head, pre);
	return box;
}

const CALLOUT_LOOK = { info: ["info", "blue"], tip: ["sparkles", "green"], alert: ["bell", "yellow"], danger: ["shield", "red"], done: ["check", "green"] };
function calloutEl({ tone, title, lines }, titles) {
	// The app's own callout (styles/content/callout.css) gives the colors for both themes.
	const [glyph, color] = CALLOUT_LOOK[tone];
	const box = el("div", "callout orbit-callout");
	box.dataset.color = color;
	const mark = el("span", "callout__icon");
	mark.innerHTML = icon(glyph, 16);
	const body = el("div", "callout__body");
	body.append(el("strong", "orbit-callout__title", title), ...lines.map((l) => write(el("p"), l, titles)));
	box.append(mark, body);
	return box;
}

function blockEl(b, titles) {
	if (b.kind === "code") return codeEl(b);
	if (b.kind === "callout") return calloutEl(b, titles);
	if (b.kind === "ul" || b.kind === "ol") {
		const list = el(b.kind);
		if (b.start) list.start = b.start;
		list.append(...b.items.map((i) => write(el("li", /^[☐☑] /.test(i) ? "is-box" : ""), i, titles)));
		return list;
	}
	if (b.kind === "quote") {
		const q = el("blockquote");
		q.append(...b.lines.map((l) => write(el("p"), l, titles)));
		return q;
	}
	return write(el("p", b.kind === "h" ? "orbit-chat__head" : ""), b.text, titles);
}

/** An answer. `titles` are its chat's cards, slanted where it names them; `fresh`: it just came, so its words fade in. */
export function answerEl(text, { titles = [], fresh = false } = {}) {
	const box = el("div", "orbit-chat__answer");
	box.append(...answerBlocks(text).map((b) => blockEl(b, titles)));
	if (fresh) fadeWords(box);
	return box;
}

/** Short answers to tap, under a question of Orbit's. */
export function repliesEl(replies) {
	const row = el("div", "orbit-chat__replies");
	row.setAttribute("role", "group");
	row.setAttribute("aria-label", "Quick replies");
	row.append(...replies.map((r) => button(r, { data: { reply: r } })));
	return row;
}

// ---- What Orbit offers ----

const noteOf = (id) => state.notes.find((n) => n.id === id);
const nameOf = (id) => shortName(noteOf(id)) || "a card";
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

const FIRST = 5; // cards of a long list shown before "Show more"

/**
 * Cards Orbit found, to tick and add to the chat. `had` are the ones in it already, `room`
 * how many more fit, `ticked` the ones ticked, `all` whether the whole list is shown.
 */
function foundEl(offer, { had, room, ticked, all }) {
	const ids = (offer.found || []).filter((id) => mayAsk(noteOf(id)));
	const box = el("section", "orbit-box orbit-found");
	const close = offer.do === "near";
	box.append(el("h3", "orbit-box__title", ids.length ? `${plural(ids.length, "card")} ${close ? "close to it" : "found"}` : close ? "No close cards yet" : `No cards found for “${offer.words}”`));
	if (!ids.length) return box;
	const left = room - ticked.size;
	const ul = el("ul", "orbit-found__list");
	for (const id of all ? ids : ids.slice(0, FIRST)) {
		const n = noteOf(id);
		const li = el("li", "orbit-found__row");
		const pick = el("input");
		pick.type = "checkbox";
		pick.dataset.tick = id;
		pick.dataset.offer = offer.id;
		pick.checked = had.has(id) || ticked.has(id);
		pick.disabled = had.has(id) || (!pick.checked && left <= 0);
		pick.setAttribute("aria-label", `Pick ${nameOf(id)}`);
		const look = el("button", "orbit-found__card");
		look.type = "button";
		look.dataset.look = id;
		look.innerHTML = typeIcon(noteType(n) || "note", "icon icon--16");
		const words = el("span", "orbit-found__words");
		words.append(el("span", "orbit-found__name", nameOf(id)), el("span", "orbit-found__when", had.has(id) ? "In this chat" : [TYPE_LABEL[noteType(n)] || "Note", dayShortLabel(new Date(n.createdAt))].join(" · ")));
		look.append(words);
		li.append(pick, look);
		ul.append(li);
	}
	box.append(ul);
	if (!all && ids.length > FIRST) box.append(button(`Show ${ids.length - FIRST} more`, { tone: "text", data: { more: offer.id } }));
	const fresh = ids.filter((id) => !had.has(id));
	const foot = el("div", "orbit-box__foot");
	if (ticked.size) foot.append(button(`Add ${plural(ticked.size, "card")}`, { tone: "main", glyph: "plus", data: { add: offer.id } }));
	else if (fresh.length && room > 0) foot.append(button(fresh.length === 1 ? "Add to chat" : fresh.length <= room ? `Add all ${fresh.length}` : `Add first ${room}`, { tone: "main", glyph: "plus", data: { add: offer.id } }));
	if (offer.do === "find" && ids.length > FIRST) foot.append(button("See in Cards", { glyph: "search", data: { see: offer.words } }));
	const held = had.size + ticked.size;
	foot.append(el("span", "orbit-box__note", room <= 0 ? "This chat is full (7 cards)" : `${held} of 7`));
	box.append(foot);
	return box;
}

/** Each thing it can do: its icon, its title, its button, and what is said once it is done. */
const ACT = {
	create: { glyph: "square-pen", title: () => "New note", go: "Save note", done: "Saved" },
	write: { glyph: "pencil", title: (o) => ["Add to ", o.cards[0]], go: "Add it", done: "Added" },
	rename: { glyph: "pencil", title: (o) => ["New title for ", o.cards[0]], go: "Rename", done: "Renamed" },
	tag: { glyph: "bookmark", title: (o) => (o.cards.length > 1 ? `Tags for ${o.cards.length} cards` : ["Tags for ", o.cards[0]]), go: "Add tags", done: "Tags added" },
	index: { glyph: "list-tree", title: (o) => `Index: ${o.title}`, go: "Add to Index", done: "Added to the Index" },
	pin: { glyph: "pin", title: (o) => ["Pin ", o.cards[0]], go: "Pin to Home", done: "Pinned" },
	back: { glyph: "calendar", title: (o) => ["Bring back ", o.cards[0]], go: "Set the day", done: "Day set" },
	summary: { glyph: "sparkles", title: (o) => ["Write a new summary of ", o.cards[0]], go: "Write it", done: "Writing it" },
	delete: { glyph: "trash", title: (o) => `Delete ${plural(o.cards.length, "card")}`, go: "Move to Trash", done: "In the Trash", tone: "danger" },
};

/** Something Orbit has ready: what will change, and the one button that does it. */
function actEl(offer) {
	const act = ACT[offer.do];
	const box = el("section", "orbit-box");
	const title = act.title(offer);
	const head = el("h3", "orbit-box__title");
	head.innerHTML = icon(act.glyph, 16);
	const said = el("span");
	if (Array.isArray(title)) said.append(title[0], el("em", "", nameOf(title[1])));
	else said.textContent = title;
	head.append(said);
	box.append(head);
	if (offer.do === "create" && offer.title) box.append(el("p", "orbit-box__name", offer.title));
	if (offer.do === "rename") box.append(el("p", "orbit-box__name", offer.title));
	if (offer.text) {
		const text = el("div", "orbit-box__text");
		text.tabIndex = 0;
		text.setAttribute("role", "group");
		text.setAttribute("aria-label", "What it wrote");
		// Boxes to tick are shown as boxes; the rest is drawn like an answer.
		text.append(answerEl(offer.text.replace(/^(\s*)[-*] \[ \] /gm, "$1- ☐ ").replace(/^(\s*)[-*] \[x\] /gim, "$1- ☑ ")));
		box.append(text);
	}
	if (offer.tags) box.append(el("p", "orbit-box__text", offer.tags.map((t) => `#${t}`).join("  ")));
	if (offer.day) box.append(el("p", "orbit-box__name", backLabel(offer.day)));
	if (offer.cards?.length > 1 || offer.do === "index" || offer.do === "delete") {
		const ul = el("ul", "orbit-box__cards");
		ul.append(...offer.cards.map((id) => el("li", "", noteOf(id) ? nameOf(id) : "A card that is gone")));
		box.append(ul);
	}
	const foot = el("div", "orbit-box__foot");
	// Brought back from the Trash: it can be deleted again.
	const done = offer.done && !(offer.do === "delete" && offer.cards.every(noteOf));
	if (done) {
		const tick = el("span", "orbit-box__done");
		tick.innerHTML = icon("check", 16);
		tick.append(act.done);
		foot.append(tick);
		if (offer.do === "create" && noteOf(offer.done)) foot.append(button("Open", { data: { openCard: offer.done } }));
		if (offer.do === "index" && state.indexes.some((x) => x.id === offer.done)) foot.append(button("Open", { data: { openIndex: offer.done } }));
	} else {
		const gone = offer.cards && !offer.cards.some((id) => mayAsk(noteOf(id)));
		if (gone) foot.append(el("span", "orbit-box__note", "This card is gone"));
		else foot.append(button(act.go, { tone: act.tone || "main", data: { act: offer.id } }));
	}
	box.append(foot);
	return box;
}

/** One offer as a box. `list` is for cards found (foundEl). */
export const offerEl = (offer, list) => (offer.do === "find" || offer.do === "near" ? foundEl(offer, list) : actEl(offer));
