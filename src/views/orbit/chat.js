// Orbit's chat on the page: its frame, the messages, the list of chats, the cards to pick
// from and a card looked at. Everything the person or the AI wrote is set as text, never
// as HTML. What the taps do: controllers/orbit/chat.js.
import "../../styles/components/orbit-chat.css";
import { chatCards, daysLeft, heartedTurns, keptChats, MAX_QUESTION, openChat, talkedAt, trashedChats } from "../../models/orbit-chats.js";
import { shortName } from "../../models/on-this-day.js";
import { orbitName } from "../../models/orbit-on.js";
import { looseCards } from "../../models/orbit-homes.js";
import { mayAsk } from "../../models/orbit-words.js";
import { state } from "../../models/state.js";
import { dayKey, dayShortLabel } from "../../utils/dates.js";
import { clockTime } from "../../utils/format.js";
import { tileEl } from "../cards/card.js";
import { reduceMotion } from "../media-queries.js";
import { arrive } from "./arrive.js";
import { actsEl, answerEl, button, el, icon, offerEl, repliesEl, weekEl } from "./pieces.js";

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
			<button class="iconbtn orbit-chat__side" type="button" data-side-open aria-label="Open the menu">${icon("menu", 20)}</button>
			<button class="iconbtn" type="button" data-do="list" aria-label="All chats" title="All chats">${icon("history", 20)}</button>
			<button class="orbit-chat__me" type="button" data-do="poke" ></button>
			<div class="orbit-chat__who"><h2 id="orbit-chat-name"></h2><p class="orbit-chat__mood" role="status"></p></div>
			<button class="iconbtn" type="button" data-do="new" aria-label="New chat" title="New chat">${icon("square-pen", 20)}</button>
			<button class="iconbtn orbit-chat__full" type="button" data-do="full" aria-pressed="false" aria-label="Full screen" title="Full screen">${icon("maximize", 20)}</button>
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
			<button class="orbit-chat__jump" type="button" data-do="jump" aria-label="Go to the newest message" title="Newest" hidden>${icon("arrow-up", 20)}</button>
			<div class="orbit-chat__quoting" hidden>${icon("reply", 16)}<p></p><button class="iconbtn" type="button" data-do="unquote" aria-label="Don't reply to it" title="Don't reply to it">${icon("x", 16)}</button></div>
			<div class="orbit-chat__picked" hidden></div>
			<div class="orbit-chat__write">
				<button class="iconbtn" type="button" data-do="pick" aria-label="Add cards" title="Add cards">${icon("plus", 20)}</button>
				<textarea rows="1" maxlength="${MAX_QUESTION}" placeholder="Ask about your cards" enterkeyhint="send"></textarea>
				<button class="orbit-chat__send" type="submit" aria-label="Send" title="Send">${icon("arrow-up", 20)}<span class="orbit-chat__stop"></span></button>
			</div>
			<p class="orbit-chat__warn">Google may read this, so keep private things out.<br /><span data-orbit-name></span> can make mistakes, so check it.</p>
		</form>`;
	document.body.append(panel);
	return panel;
}

/** Puts the name the person gave it everywhere the chat says it. */
export function paintName(panel) {
	const name = orbitName();
	panel.querySelector("#orbit-chat-name").textContent = name;
	panel.querySelector(".orbit-chat__me").setAttribute("aria-label", `Play with ${name}`);
	panel.querySelector("textarea").setAttribute("aria-label", `Message to ${name}`);
	panel.querySelector(".orbit-chat__warn [data-orbit-name]").textContent = name;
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

/**
 * One message. For Orbit's: `fresh`, it came just now, so it comes in bit by bit (arrive.js); `titles`, the
 * names of the chat's cards; `last`, nothing was said after it, so its quick replies still
 * fit; `list(offer)` gives what a list of found cards needs (pieces.js).
 */
function turnEl(t, { fresh = false, titles = [], last = false, list } = {}) {
	const row = el("div", `orbit-chat__turn orbit-chat__turn--${t.who}`);
	if (t.id) row.dataset.turn = t.id;
	row.append(el("span", "sr-only", t.who === "me" ? "You:" : `${orbitName()}:`));
	if (t.cards?.length) row.append(cardsRow(t.cards));
	if (t.about) row.append(quoteEl(t.about));
	if (t.text) row.append(t.who === "me" ? el("p", "orbit-chat__said", t.text) : answerEl(t.text, { titles, id: t.id }));
	for (const o of t.offers || []) row.append(offerEl(o, list(o)));
	if (last && t.replies?.length) row.append(repliesEl(t.replies));
	if (t.who === "orbit") row.append(actsEl(t));
	if (fresh && !reduceMotion.matches) arrive(row);
	return row;
}

/** An answer's words with none of its marks, on one line. */
const plainLine = (text) => text.replace(/^\s*(?:>\s?|[-*]\s+|#+\s+|`{3}.*$)/gm, "").replace(/\[!\w+\]|[*`]/g, "").replace(/\s+/g, " ").trim();

/** Over a message: the start of the answer it replies to. */
function quoteEl(about) {
	const q = el("p", "orbit-chat__quote");
	q.innerHTML = icon("reply", 12);
	q.append(el("span", "sr-only", "Reply to: "), el("span", "", plainLine(about).slice(0, 120)));
	return q;
}

/** Over the box: the answer that is being replied to, or nothing. */
export function paintQuoting(panel, about = "") {
	const row = panel.querySelector(".orbit-chat__quoting");
	row.hidden = !about;
	row.querySelector("p").textContent = plainLine(about).slice(0, 160);
}

/** The chat over everything, or as it was. */
export function paintFull(panel, on) {
	panel.classList.toggle("orbit-chat--full", on);
	document.documentElement.classList.toggle("orbit-full", on);
	const b = panel.querySelector('[data-do="full"]');
	b.title = on ? "Smaller" : "Full screen";
	b.setAttribute("aria-label", b.title);
	b.innerHTML = icon(on ? "minimize" : "maximize", 20);
	b.setAttribute("aria-pressed", String(on));
}

/** The notes Orbit keeps, folded at the top. */
function notesEl(notes) {
	const box = el("details", "orbit-chat__notes");
	const head = el("summary", "", `${orbitName()}'s notes (${notes.length})`);
	const list = el("ul");
	list.append(...notes.map((n) => el("li", "", n)));
	box.append(head, list);
	return box;
}

/** A new chat: what to do, and what the app can do by itself, with no message used up. */
function helloEl() {
	const box = el("div", "orbit-chat__hello");
	box.append(el("p", "", `Pick some cards to ask about, or ask ${orbitName()} to find one.`));
	const row = el("div", "orbit-chat__starts");
	row.append(button("Pick cards", { glyph: "plus", data: { do: "pick" } }));
	box.append(row);
	if (looseCards().length) row.append(button("Find lost cards", { glyph: "list-tree", data: { do: "lost" } }));
	return box;
}

/** "Today", "Yesterday" or the date. */
function dayWords(at) {
	const day = dayKey(new Date(at));
	const back = (n) => dayKey(new Date(new Date().setDate(new Date().getDate() - n)));
	return day === back(0) ? "Today" : day === back(1) ? "Yesterday" : dayShortLabel(new Date(at));
}

/** The messages, with the day over each new one; none when all of them are from today. */
function withDays(turns, draw) {
	let day = dayKey(new Date());
	return turns.flatMap((t, i) => {
		const was = day;
		day = dayKey(new Date(t.at));
		return day === was ? [draw(t, i)] : [el("p", "orbit-chat__day", dayWords(t.at)), draw(t, i)];
	});
}

/** Three dots where the answer will be: Orbit itself thinks at the top. */
function dotsEl() {
	const dots = el("div", "orbit-chat__dots");
	dots.setAttribute("aria-hidden", "true");
	dots.append(el("i"), el("i"), el("i"));
	return dots;
}

export const SHOWN = 30; // messages drawn at a time: a chat of hundreds would take seconds

/**
 * The messages, the newest ones; `pages` is how many times older ones were asked for, `older` whether that is why it is drawn now. `chat` is null for a new one; `pending` is the question being answered
 * ({ text, cards }); `trouble` is { text, signIn, retry } when it could not be. `fresh` is the ID of an
 * answer that just came; `week`, the weekly look back when it is time for it; `stay`: only a box in it changed, so it stays where it is;
 * `to`, the ID of a message to go to.
 */
export function paintTalk(panel, { chat, pending, trouble, pages = 0, older = false, fresh = "", stay = false, to = "", list, week = null }) {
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
	const titles = chatCards(chat).map(noteOf).filter(mayAsk).map((n) => n.title || n.article?.title || "");
	parts.push(...withDays(turns, (t, i) => turnEl(t, { fresh: t.id === fresh, titles, last: i === turns.length - 1 && !pending, list })));
	if (pending) parts.push(turnEl({ who: "me", text: pending.text, cards: pending.cards, about: pending.about }), dotsEl());
	if (!chat && !pending) parts.push(...(week ? [weekEl(week)] : []), helloEl());
	if (trouble) {
		const t = el("div", "orbit-chat__trouble");
		t.setAttribute("role", "alert");
		t.append(el("p", "", trouble.text));
		if (trouble.signIn || trouble.retry) {
			const b = el("button", "orbit-chat__text-btn", trouble.signIn ? "Sign in" : "Try again");
			b.type = "button";
			b.dataset.do = trouble.signIn ? "sign-in" : "again";
			t.append(b);
		}
		parts.push(t);
	}
	const at = talk.scrollTop;
	const below = older ? talk.scrollHeight - at : 0;
	talk.replaceChildren(...parts);
	requestAnimationFrame(() => paintJump(panel));
	if (stay) return (talk.scrollTop = at);
	// The newest message in sight: an answer from its start, as it may be long.
	requestAnimationFrame(() => {
		// Older ones came in above: what was being read stays where it is.
		if (older) return (talk.scrollTop = talk.scrollHeight - below);
		if (!chat && !pending && !trouble) return (talk.scrollTop = 0);
		const end = (to && talk.querySelector(`[data-turn="${CSS.escape(to)}"]`)) || talk.lastElementChild;
		if (end?.matches(".orbit-chat__turn--orbit")) talk.scrollTop += end.getBoundingClientRect().top - talk.getBoundingClientRect().top - 12; // not scrollIntoView: it moves the whole window too
		else talk.scrollTop = talk.scrollHeight;
	});
}

/** Lets go of the cards drawn to pick from or looked at: they hold pictures. */
export function emptyCards(panel) {
	panel.querySelector(".orbit-chat__wall").replaceChildren();
	panel.querySelector(".orbit-chat__card").replaceChildren();
}

/** The head of a list inside the list: a way back and its name. */
function shelfHead(name, ...more) {
	const head = el("div", "orbit-chat__trash-head");
	const back = el("button", "iconbtn");
	back.type = "button";
	back.dataset.do = "untrash";
	back.setAttribute("aria-label", "Back to the chats");
	back.innerHTML = icon("arrow-left", 20);
	head.append(back, el("h3", "", name), ...more);
	return head;
}

/** What a list with nothing in it says: a drop of glass and two lines, as on the app's Trash page. */
function emptyEl(glyph, title, text) {
	const box = el("div", "orbit-chat__empty");
	const drop = el("span", "orbit-chat__empty-icon");
	drop.innerHTML = icon(glyph, 32);
	box.append(drop, el("h4", "", title), el("p", "", text));
	return box;
}

/** A row's icon, as a card's has on an Index page. */
function rowIcon(glyph) {
	const s = el("span", "orbit-chat__kind");
	s.innerHTML = icon(glyph, 16);
	return s;
}

/** Every answer with a heart: a tap goes to it in its chat. */
function paintHearts(list, all) {
	const ul = el("ul");
	for (const { chat, turn } of heartedTurns(all)) {
		const li = el("li", "orbit-chat__row");
		const open = el("button", "orbit-chat__open");
		open.type = "button";
		Object.assign(open.dataset, { chat: chat.id, turn: turn.id });
		open.append(el("span", "orbit-chat__loved", plainLine(turn.text).slice(0, 240)), el("span", "orbit-chat__when", `${chat.title} · ${dayWords(turn.at)}`));
		const off = el("button", "iconbtn orbit-chat__heart");
		off.type = "button";
		off.title = "Take the heart off";
		off.setAttribute("aria-label", off.title);
		off.setAttribute("aria-pressed", "true");
		off.innerHTML = icon("heart", 16);
		Object.assign(off.dataset, { heart: turn.id, in: chat.id });
		li.append(open, off);
		ul.append(li);
	}
	list.replaceChildren(shelfHead("Hearts"), ul.children.length ? ul : emptyEl("heart", "No hearts yet", "Tap the heart under an answer you like, and it waits for you here."));
}

/** The list: the chat still going on, the ones that are done, and the ways to the hearts and the Trash. `shelf`: "trash" or "hearts" shows what is in it instead. */
export function paintList(panel, all, currentId, { shelf = "", unread = "" } = {}) {
	const list = panel.querySelector(".orbit-chat__list");
	if (shelf === "hearts") return paintHearts(list, all);
	const trash = shelf === "trash";
	const row = (chat) => {
		const li = el("li", "orbit-chat__row");
		li.dataset.row = chat.id;
		const open = el(trash ? "div" : "button", "orbit-chat__open");
		if (!trash) {
			open.type = "button";
			open.dataset.chat = chat.id;
			if (chat.id === currentId) open.setAttribute("aria-current", "true");
		}
		const cards = chatCards(chat).length;
		const at = talkedAt(chat);
		const when = trash ? `Gone in ${daysLeft(chat)} day${daysLeft(chat) === 1 ? "" : "s"}` : Date.now() - Date.parse(at) < 20 * 60 * 60 * 1000 ? clockTime(at) : dayWords(at);
		const title = el("span", "orbit-chat__title", chat.title);
		if (chat.id === unread) title.append(el("span", "orbit-dot-new"), el("span", "sr-only", " (new answer)"));
		open.append(title, el("span", "orbit-chat__when", [when, cards && `${cards} card${cards === 1 ? "" : "s"}`].filter(Boolean).join(" · ")));
		const act = (name, glyph, data) => {
			const b = el("button", "iconbtn orbit-chat__del");
			b.type = "button";
			b.title = name;
			b.setAttribute("aria-label", `${name}: ${chat.title}`);
			b.innerHTML = icon(glyph, 16);
			Object.assign(b.dataset, data);
			return b;
		};
		li.append(rowIcon("message-square"), open, ...(trash ? [act("Restore", "rotate-ccw", { restore: chat.id }), act("Delete forever", "trash", { forever: chat.id })] : [act("Move to Trash", "trash", { del: chat.id })]));
		return li;
	};
	const group = (title, chats) => {
		if (!chats.length) return [];
		const ul = el("ul");
		ul.append(...chats.map(row));
		return [el("h3", "", title), ul];
	};
	const [kept, gone] = [keptChats(all), trashedChats(all)];
	if (trash) {
		const head = shelfHead("Trash", ...(gone.length ? [button("Empty", { tone: "danger", data: { do: "empty" } })] : []));
		const ul = el("ul");
		ul.append(...gone.map(row));
		if (gone.length) list.replaceChildren(head, el("p", "orbit-chat__when", "Chats here go for good after 30 days."), ul);
		else list.replaceChildren(head, emptyEl("trash", "The Trash is empty", "Chats you delete wait here for 30 days, so you can bring them back."));
		return;
	}
	const going = openChat(all);
	const hearts = heartedTurns(all).length;
	list.replaceChildren(...(kept.length >= FIND_FROM ? [findChatEl()] : []), ...(hearts ? [button(`Hearts (${hearts})`, { tone: "text", glyph: "heart", data: { do: "hearts" } })] : []), ...group("Chats", kept.filter((c) => c === going)), ...group("Done", kept.filter((c) => c !== going)));
	if (!kept.length) list.append(emptyEl("message-square", "No chats yet", "Ask something, and the chat is kept here."));
	if (gone.length) list.append(button(`Trash (${gone.length})`, { tone: "text", glyph: "trash", data: { do: "trash" } }));
}

const FIND_FROM = 6; // chats before the list has a search

function findChatEl() {
	const box = el("div", "orbit-chat__find");
	box.innerHTML = '<label class="sr-only" for="orbit-find-chat">Find a chat</label><input id="orbit-find-chat" type="search" placeholder="Find a chat" autocomplete="off" enterkeyhint="search" />';
	return box;
}

/** Leaves only the chats that say `words`, in their name or any message. */
export function filterList(panel, all, words) {
	const find = words.trim().toLowerCase();
	const fits = new Set(keptChats(all).filter((c) => !find || [c.title, ...c.turns.map((t) => t.text)].some((x) => x.toLowerCase().includes(find))).map((c) => c.id));
	const list = panel.querySelector(".orbit-chat__list");
	for (const ul of list.querySelectorAll("ul")) {
		for (const li of ul.children) li.hidden = !fits.has(li.dataset.row);
		ul.hidden = ul.previousElementSibling.hidden = [...ul.children].every((li) => li.hidden);
	}
	list.querySelector(".orbit-chat__none")?.remove();
	if (!fits.size) list.querySelector(".orbit-chat__find").after(el("p", "orbit-chat__hello orbit-chat__none", "No chat says that."));
}

/** Shows the way to the newest message while it is out of sight. */
export function paintJump(panel) {
	const talk = panel.querySelector(".orbit-chat__talk");
	panel.querySelector(".orbit-chat__jump").hidden = talk.hidden || talk.scrollHeight - talk.scrollTop - talk.clientHeight < 240;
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
