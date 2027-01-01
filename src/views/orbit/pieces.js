// The pieces an answer of Orbit's is built from: words, lists, code, callouts, buttons, a
// list of cards to add, and the box that waits for a yes. Everything the AI wrote is set as
// text, never as HTML. What the taps do: controllers/orbit/chat.js and offers.js.
import "../../styles/components/orbit-pieces.css";
import { noteType, TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { backLabel } from "../../models/come-back.js";
import { findIndex } from "../../models/indexes.js";
import { shortName } from "../../models/on-this-day.js";
import { answerBlocks, spans } from "../../models/orbit-answer.js";
import { looseCards } from "../../models/orbit-homes.js";
import { mayAsk } from "../../models/orbit-words.js";
import { state } from "../../models/state.js";
import { whyWords } from "../../models/space-why.js";
import { dayKey, dayShortLabel } from "../../utils/dates.js";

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

// ---- Long pieces, shown shorter ----

const short = new Map(); // what the person chose for a piece, by its key: true is short
const LONG = { words: 420, lines: 8 };
const isLong = (lines) => lines.length > LONG.lines || lines.join(" ").length > LONG.words;

/** A long piece with a button that shows less or more of it. `start`: whether it begins short. */
function foldEl(piece, key, start = false) {
	const box = el("div", "orbit-fold");
	const part = el("div", "orbit-fold__part");
	part.append(piece);
	box.append(part, button("", { tone: "text", data: { fold: key } }));
	paintFold(box, short.get(key) ?? start);
	return box;
}

function paintFold(box, on) {
	box.classList.toggle("is-short", on);
	const b = box.querySelector("[data-fold]");
	b.setAttribute("aria-expanded", String(!on));
	b.replaceChildren(el("span", "", on ? "Show more" : "Show less"));
}

export function toggleFold(b) {
	const box = b.closest(".orbit-fold");
	const on = !box.classList.contains("is-short");
	short.set(b.dataset.fold, on);
	paintFold(box, on);
	// What was being read may be far above now.
	if (on) box.scrollIntoView({ block: "nearest" });
}

/** An answer. `titles` are its chat's cards, slanted where it names them; `id` its message, so a long list or callout can be made short. Code never is. */
export function answerEl(text, { titles = [], id = "" } = {}) {
	const box = el("div", "orbit-chat__answer");
	box.append(...answerBlocks(text).map((b, i) => (id && b.kind !== "code" && isLong(b.items || b.lines || []) ? foldEl(blockEl(b, titles), `${id}:${i}`) : blockEl(b, titles))));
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

/** One card of a list, with its name to tap; `tick` adds a box: { on, off (can't be changed), offer }. */
function rowEl(id, { tick = null, note = "" } = {}) {
	const n = noteOf(id);
	const li = el("li", "orbit-found__row");
	if (tick) {
		const pick = el("input");
		pick.type = "checkbox";
		pick.dataset.tick = id;
		pick.dataset.offer = tick.offer;
		pick.checked = tick.on;
		pick.disabled = !!tick.off;
		pick.setAttribute("aria-label", `Pick ${nameOf(id)}`);
		li.append(pick);
	}
	const look = el("button", "orbit-found__card");
	look.type = "button";
	look.dataset.look = id;
	look.innerHTML = typeIcon(noteType(n) || "note", "icon icon--16");
	const words = el("span", "orbit-found__words");
	words.append(el("span", "orbit-found__name", nameOf(id)), el("span", "orbit-found__when", note || [TYPE_LABEL[noteType(n)] || "Note", dayShortLabel(new Date(n.createdAt))].join(" · ")));
	look.append(words);
	li.append(look);
	return li;
}

/** The rows of a list: the first few, and the rest once "Show more" was tapped. */
function rowsIn(box, offer, ids, all, row) {
	const ul = el("ul", "orbit-found__list");
	ul.append(...(all ? ids : ids.slice(0, FIRST)).map(row));
	box.append(ul);
	if (ids.length > FIRST) box.append(all ? button("Show less", { tone: "text", data: { less: offer.id } }) : button(`Show ${ids.length - FIRST} more`, { tone: "text", data: { more: offer.id } }));
}

/** Cards in no Index, each with the Index that fits it, or a way to pick one. */
function lostEl(offer, { all }) {
	const ids = (offer.found || []).filter((id) => mayAsk(noteOf(id)));
	const left = looseCards().length;
	const box = el("section", "orbit-box orbit-found");
	box.append(el("h3", "orbit-box__title", left ? `${plural(left, "card")} in no Index` : "Every card here has a home"));
	if (!ids.length) return box;
	const loose = new Set(looseCards().map((n) => n.id));
	rowsIn(box, offer, ids, all, (id) => {
		if (!loose.has(id)) {
			const home = state.indexes.find((x) => x.entries.some((e) => e.kind === "note" && e.id === id));
			const li = rowEl(id, { note: home ? `In ${home.name}` : "On another card" });
			li.insertAdjacentHTML("beforeend", `<span class="orbit-found__ok">${icon("check", 16)}</span>`);
			return li;
		}
		const li = rowEl(id);
		li.classList.add("orbit-found__row--home");
		const fits = findIndex(offer.homes?.[id]);
		const acts = el("div", "orbit-found__acts");
		if (fits) {
			const put = button(`Put in ${fits.name}`, { data: { home: id, index: fits.id } });
			put.setAttribute("aria-label", `Put in ${fits.name}: ${nameOf(id)}`);
			acts.append(put);
		}
		const pick = button(fits ? "Other" : "Pick an Index", { tone: fits ? "text" : "soft", data: { choose: id } });
		pick.setAttribute("aria-label", `${fits ? "Other Index" : "Pick an Index"} for ${nameOf(id)}`);
		acts.append(pick);
		li.append(acts);
		return li;
	});
	// More than one list holds: the rest is a search away.
	if (left > ids.length) {
		const foot = el("div", "orbit-box__foot");
		foot.append(button("See all in Cards", { glyph: "search", data: { see: "is:unlisted" } }));
		box.append(foot);
	}
	return box;
}

/** Cards found for one Index, all ticked: the person takes off what doesn't belong, then makes it. */
function gatherEl(offer, { ticked, all }) {
	const ids = (offer.found || []).filter((id) => mayAsk(noteOf(id)));
	const box = el("section", "orbit-box orbit-found");
	const head = el("h3", "orbit-box__title");
	head.innerHTML = icon("list-tree", 16);
	head.append(el("span", "", ids.length ? `Index: ${offer.title}` : `No cards found for “${offer.words}”`));
	box.append(head);
	if (!ids.length) return box;
	rowsIn(box, offer, ids, all, (id) => rowEl(id, offer.done ? {} : { tick: { on: ticked.has(id), offer: offer.id } }));
	const foot = el("div", "orbit-box__foot");
	if (offer.done) foot.append(doneEl("Added to the Index"), ...(findIndex(offer.done) ? [button("Open", { data: { openIndex: offer.done } })] : []));
	else {
		const old = state.indexes.some((x) => x.name.toLowerCase() === offer.title.toLowerCase());
		const many = ids.filter((id) => ticked.has(id)).length;
		foot.append(button(old ? `Add ${plural(many, "card")}` : `Make Index with ${plural(many, "card")}`, { tone: "main", data: { act: offer.id }, disabled: !many }));
	}
	box.append(foot);
	return box;
}

/** The weekly look back, over a new chat: `week` from models/orbit-week.js. */
export function weekEl(week) {
	const box = el("section", "orbit-box orbit-found orbit-week");
	const head = el("h3", "orbit-box__title");
	head.innerHTML = icon("calendar", 16);
	head.append(el("span", "", "Your last 7 days"));
	box.append(head, el("p", "orbit-box__name", `${plural(week.cards.length, "card")} saved`));
	if (week.tag) box.append(el("p", "orbit-box__line", `${week.tag.count} of them are tagged ${week.tag.name}.`));
	if (week.pair) {
		const { card, older, e } = week.pair;
		const ul = el("ul", "orbit-found__list");
		ul.append(rowEl(card.id, { note: "Saved this week" }), rowEl(older.id, { note: `${dayShortLabel(new Date(older.createdAt))} · ${whyWords(e, card, older)}` }));
		box.append(el("p", "orbit-box__line", "An older card goes with a new one:"), ul);
	}
	const loose = new Set(looseCards().map((n) => n.id));
	const lost = week.cards.filter((n) => loose.has(n.id)).length;
	if (lost) box.append(el("p", "orbit-box__line", `${plural(lost, "new card")} ${lost === 1 ? "sits" : "sit"} in no Index.`));
	const foot = el("div", "orbit-box__foot");
	if (lost) foot.append(button(lost === 1 ? "Give it a home" : "Give them a home", { tone: "main", data: { do: "week-lost" } }));
	foot.append(button("See the cards", { data: { see: "on:7d" } }), button("Skip", { tone: "text", data: { do: "week-skip" } }));
	box.append(foot);
	return box;
}

function doneEl(words) {
	const tick = el("span", "orbit-box__done");
	tick.innerHTML = icon("check", 16);
	tick.append(words);
	return tick;
}

/** Under every answer, as icons only: heart, reply, keep as a note, new chat with it, ask the AI instead (when it was answered with none), copy. */
export function actsEl(turn) {
	const row = el("div", "orbit-chat__acts");
	row.setAttribute("role", "group");
	row.setAttribute("aria-label", "This answer");
	const act = (glyph, name, data) => {
		const b = el("button", "iconbtn");
		b.type = "button";
		b.title = name;
		b.setAttribute("aria-label", name);
		b.innerHTML = icon(glyph, 16);
		Object.assign(b.dataset, data);
		row.append(b);
		return b;
	};
	act("heart", turn.hearted ? "Take the heart off" : "Heart", { heart: turn.id }).setAttribute("aria-pressed", String(!!turn.hearted));
	act("reply", "Reply", { quote: turn.id });
	if (turn.kept && noteOf(turn.kept)) act("square-check", "Open its note", { openCard: turn.kept });
	else act("square-plus", "Save as a note", { keep: turn.id });
	act("message-square-plus", "New chat with this answer", { fork: turn.id });
	if (turn.alone) act("bot-message-square", "Ask the AI instead", { ai: turn.id });
	act("copy", "Copy the answer", { copy: turn.id });
	return row;
}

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
	rowsIn(box, offer, ids, all, (id) => {
		const on = had.has(id) || ticked.has(id);
		return rowEl(id, { tick: { on, off: had.has(id) || (!on && left <= 0), offer: offer.id }, note: had.has(id) ? "In this chat" : "" });
	});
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
	back: { glyph: "calendar", title: (o) => (o.cards.length > 1 ? `Bring back ${o.cards.length} cards` : ["Bring back ", o.cards[0]]), go: "Set the day", done: "Day set" },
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
		text.setAttribute("role", "group");
		text.setAttribute("aria-label", "What it wrote");
		// Boxes to tick are shown as boxes; the rest is drawn like an answer.
		text.append(answerEl(offer.text.replace(/^(\s*)[-*] \[ \] /gm, "$1- ☐ ").replace(/^(\s*)[-*] \[x\] /gim, "$1- ☑ ")));
		box.append(isLong(offer.text.split("\n")) ? foldEl(text, offer.id, true) : text);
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
		foot.append(doneEl(act.done));
		if (offer.do === "create" && noteOf(offer.done)) foot.append(button("Open", { data: { openCard: offer.done } }));
		if (offer.do === "index" && state.indexes.some((x) => x.id === offer.done)) foot.append(button("Open", { data: { openIndex: offer.done } }));
	} else {
		const gone = offer.cards && !offer.cards.some((id) => mayAsk(noteOf(id)));
		if (gone) foot.append(el("span", "orbit-box__note", "This card is gone"));
		else if (offer.do === "back") {
			// A box left waiting until its day went by needs a new one.
			const late = offer.day < dayKey(new Date());
			if (!late) foot.append(button(act.go, { tone: "main", data: { act: offer.id } }));
			foot.append(button(late ? "Pick a new day" : "Other day", { data: { day: offer.id } }));
		} else foot.append(button(act.go, { tone: act.tone || "main", data: { act: offer.id } }));
	}
	box.append(foot);
	return box;
}

const LISTS = { find: foundEl, near: foundEl, lost: lostEl, gather: gatherEl };
/** One offer as a box. `list` is for the ones that show cards to pick (foundEl). */
export const offerEl = (offer, list) => (LISTS[offer.do] ? LISTS[offer.do](offer, list) : actEl(offer));
