// Orbit's chat on the page: its frame, the messages, the list of chats, the cards to pick
// from and a card looked at. Everything the person or the AI wrote is set as text, never
// as HTML. What the taps do: controllers/orbit/chat.js.
import "../../styles/components/orbit-chat.css";
import { chatCards, MAX_QUESTION, openChat, talkedAt } from "../../models/orbit-chats.js";
import { shortName } from "../../models/on-this-day.js";
import { mayAsk } from "../../models/orbit-words.js";
import { state } from "../../models/state.js";
import { dayShortLabel } from "../../utils/dates.js";
import { clockTime } from "../../utils/format.js";
import { tileEl } from "../cards/card.js";

const icon = (name, size = 24) => `<svg class="icon icon--${size}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

/** The frame, hidden until it is opened. */
export function buildChat() {
	const panel = el("section", "orbit-chat");
	panel.id = "orbit-chat";
	panel.hidden = true;
	panel.tabIndex = -1;
	panel.setAttribute("role", "dialog");
	panel.setAttribute("aria-labelledby", "orbit-chat-name");
	panel.innerHTML = `
		<header class="orbit-chat__top">
			<button class="iconbtn" type="button" data-do="list" aria-label="All chats" title="All chats">${icon("menu", 20)}</button>
			<button class="orbit-chat__me" type="button" data-do="poke" aria-label="Play with Orbit"></button>
			<div class="orbit-chat__who"><h2 id="orbit-chat-name">Orbit</h2><p class="orbit-chat__mood" role="status"></p></div>
			<button class="iconbtn" type="button" data-do="new" aria-label="New chat" title="New chat">${icon("square-pen", 20)}</button>
			<button class="iconbtn" type="button" data-do="close" aria-label="Close" title="Close">${icon("x", 20)}</button>
		</header>
		<div class="orbit-chat__view orbit-chat__talk" tabindex="0" role="log" aria-label="Messages"></div>
		<div class="orbit-chat__view orbit-chat__list" hidden></div>
		<div class="orbit-chat__view orbit-chat__pick" hidden>
			<div class="orbit-chat__find"><label class="sr-only" for="orbit-find">Find a card</label><input id="orbit-find" type="search" placeholder="Find a card, or type its ID" autocomplete="off" enterkeyhint="search" /><button class="orbit-chat__text-btn" type="button" data-do="picked">Done</button></div>
			<div class="orbit-chat__wall" tabindex="-1"></div>
		</div>
		<div class="orbit-chat__view orbit-chat__see" hidden>
			<div class="orbit-chat__find"><button class="iconbtn" type="button" data-do="back" aria-label="Back to the chat">${icon("arrow-left", 20)}</button><button class="orbit-chat__text-btn" type="button" data-do="open-card">Open card</button></div>
			<div class="orbit-chat__card"></div>
		</div>
		<form class="orbit-chat__box">
			<div class="orbit-chat__picked" hidden></div>
			<div class="orbit-chat__write">
				<button class="iconbtn" type="button" data-do="pick" aria-label="Add cards" title="Add cards">${icon("plus", 20)}</button>
				<textarea rows="1" maxlength="${MAX_QUESTION}" aria-label="Message to Orbit" placeholder="Ask about your cards" enterkeyhint="send"></textarea>
				<button class="orbit-chat__send" type="submit" aria-label="Send" title="Send">${icon("arrow-up", 20)}</button>
			</div>
			<p class="orbit-chat__warn">Google may read this, so keep private things out. Orbit can make mistakes, so check it.</p>
		</form>`;
	document.body.append(panel);
	return panel;
}

const VIEWS = ["talk", "list", "pick", "see"];
/** Shows one of the four: talk, list, pick or see. The box stays only under the talk. */
export function showPart(panel, part) {
	for (const v of VIEWS) panel.querySelector(`.orbit-chat__${v}`).hidden = v !== part;
	panel.querySelector(".orbit-chat__box").hidden = part !== "talk";
	panel.querySelector('[data-do="list"]').setAttribute("aria-pressed", String(part === "list"));
}

const noteOf = (id) => state.notes.find((n) => n.id === id);

/** One card of a chat, small, as it looks; a tap previews it. `remove` adds the × that takes it off. */
function chatCard(id, { remove = false } = {}) {
	const n = noteOf(id);
	if (!mayAsk(n)) return el("p", "orbit-chat__lost", n ? "A card kept private now" : "A card that is gone");
	const wrap = el("div", "orbit-chat__mini");
	const tile = tileEl(n);
	tile.inert = true;
	// The button lies over the card: a card's face holds links and boxes of its own.
	const look = el("button", "orbit-chat__look");
	look.type = "button";
	look.dataset.look = id;
	look.setAttribute("aria-label", `Look at ${shortName(n) || "this card"}`);
	wrap.append(tile, look);
	if (remove) {
		const x = el("button", "orbit-chat__off");
		x.type = "button";
		x.dataset.off = id;
		x.setAttribute("aria-label", `Take off ${shortName(n) || "this card"}`);
		x.innerHTML = icon("x", 12);
		wrap.append(x);
	}
	return wrap;
}

function cardsRow(ids, options) {
	const row = el("div", "orbit-chat__cards");
	row.append(...ids.map((id) => chatCard(id, options)));
	return row;
}

/** An answer's plain text: paragraphs, and lines that start with "- " or "1." as a list. */
function answerEl(text) {
	const box = el("div", "orbit-chat__answer");
	let list = null;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		const item = /^(?:[-•*]|(\d{1,2})[.)])\s+(.*)$/.exec(line);
		if (!item) {
			list = null;
			if (line) box.append(el("p", "", line));
			continue;
		}
		const tag = item[1] ? "ol" : "ul";
		if (list?.localName !== tag) {
			list = el(tag);
			if (item[1]) list.start = Number(item[1]);
			box.append(list);
		}
		list.append(el("li", "", item[2]));
	}
	return box;
}

function turnEl(t) {
	const row = el("div", `orbit-chat__turn orbit-chat__turn--${t.who}`);
	row.append(el("span", "sr-only", t.who === "me" ? "You:" : "Orbit:"));
	if (t.cards?.length) row.append(cardsRow(t.cards));
	if (t.text) row.append(t.who === "me" ? el("p", "orbit-chat__said", t.text) : answerEl(t.text));
	return row;
}

/** The notes Orbit keeps, folded at the top. */
function notesEl(notes) {
	const box = el("details", "orbit-chat__notes");
	const head = el("summary", "", `Orbit's notes (${notes.length})`);
	const list = el("ul");
	list.append(...notes.map((n) => el("li", "", n)));
	box.append(head, list);
	return box;
}

const SHOWN = 30; // messages drawn at a time: a chat of hundreds would take seconds

/**
 * The messages, the newest ones; `pages` is how many times older ones were asked for, `older` whether that is why it is drawn now. `chat` is null for a new one; `pending` is the question being answered
 * ({ text, cards }); `trouble` is { text, signIn } when it could not be.
 */
export function paintTalk(panel, { chat, pending, trouble, pages = 0, older = false }) {
	const talk = panel.querySelector(".orbit-chat__talk");
	const wasOpen = !!talk.querySelector(".orbit-chat__notes")?.open;
	const parts = [];
	if (chat?.notes.length) parts.push(notesEl(chat.notes));
	if (parts.length) parts[0].open = wasOpen;
	const turns = (chat?.turns || []).slice(-SHOWN * (pages + 1));
	if (turns.length < (chat?.turns.length || 0)) {
		const more = el("button", "orbit-chat__text-btn orbit-chat__older", "Show older messages");
		more.type = "button";
		more.dataset.do = "older";
		parts.push(more);
	}
	parts.push(...turns.map(turnEl));
	if (pending) parts.push(turnEl({ who: "me", ...pending }));
	if (!chat && !pending) parts.push(el("p", "orbit-chat__hello", "Tap + to add cards, then ask about them."));
	if (trouble) {
		const t = el("div", "orbit-chat__trouble");
		t.setAttribute("role", "alert");
		t.append(el("p", "", trouble.text));
		if (trouble.signIn) {
			const b = el("button", "orbit-chat__text-btn", "Sign in");
			b.type = "button";
			b.dataset.do = "sign-in";
			t.append(b);
		}
		parts.push(t);
	}
	const below = older ? talk.scrollHeight - talk.scrollTop : 0;
	talk.replaceChildren(...parts);
	// The newest message in sight: an answer from its start, as it may be long.
	requestAnimationFrame(() => {
		// Older ones came in above: what was being read stays where it is.
		if (older) return (talk.scrollTop = talk.scrollHeight - below);
		const end = talk.lastElementChild;
		if (end?.matches(".orbit-chat__turn--orbit")) talk.scrollTop += end.getBoundingClientRect().top - talk.getBoundingClientRect().top - 12; // not scrollIntoView: it moves the whole window too
		else talk.scrollTop = talk.scrollHeight;
	});
}

/** Lets go of the cards drawn to pick from or looked at: they hold pictures. */
export function emptyCards(panel) {
	panel.querySelector(".orbit-chat__wall").replaceChildren();
	panel.querySelector(".orbit-chat__card").replaceChildren();
}

/** The list: the chat still going on, then the ones that are done. */
export function paintList(panel, all, currentId) {
	const list = panel.querySelector(".orbit-chat__list");
	const going = openChat(all);
	const row = (chat) => {
		const li = el("li", "orbit-chat__row");
		const open = el("button", "orbit-chat__open");
		open.type = "button";
		open.dataset.chat = chat.id;
		if (chat.id === currentId) open.setAttribute("aria-current", "true");
		const cards = chatCards(chat).length;
		const at = talkedAt(chat);
		const when = Date.now() - Date.parse(at) < 20 * 60 * 60 * 1000 ? clockTime(at) : dayShortLabel(new Date(at));
		open.append(el("span", "orbit-chat__title", chat.title), el("span", "orbit-chat__when", [when, cards && `${cards} card${cards === 1 ? "" : "s"}`].filter(Boolean).join(" · ")));
		const del = el("button", "iconbtn orbit-chat__del");
		del.type = "button";
		del.dataset.del = chat.id;
		del.title = "Delete chat";
		del.setAttribute("aria-label", `Delete ${chat.title}`);
		del.innerHTML = icon("trash", 16);
		li.append(open, del);
		return li;
	};
	const group = (title, chats) => {
		if (!chats.length) return [];
		const ul = el("ul");
		ul.append(...chats.map(row));
		return [el("h3", "", title), ul];
	};
	list.replaceChildren(...group("Chats", all.chats.filter((c) => c === going)), ...group("Done", all.chats.filter((c) => c !== going)));
	if (!all.chats.length) list.append(el("p", "orbit-chat__hello", "No chats yet."));
}

/** The cards picked for the next message, over the box. */
export function paintPicked(panel, ids) {
	const row = panel.querySelector(".orbit-chat__picked");
	row.hidden = !ids.length;
	row.replaceChildren(...(ids.length ? [cardsRow(ids, { remove: true })] : []));
}

/** One card, larger. Its checkboxes can be ticked; its links go nowhere, so a tap never leaves the chat. */
export function paintCard(panel, n) {
	const tile = tileEl(n);
	for (const a of tile.querySelectorAll("a[href]")) a.removeAttribute("href");
	for (const b of tile.querySelectorAll("button, [tabindex]")) b.tabIndex = -1;
	tile.querySelector(".card")?.removeAttribute("tabindex");
	panel.querySelector(".orbit-chat__card").replaceChildren(tile);
}
