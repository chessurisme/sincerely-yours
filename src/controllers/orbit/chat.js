// Orbit's chat: opening and closing it, writing, adding cards, the list of chats and
// deleting one. What is kept: models/orbit-chats.js; how it is drawn: views/orbit/chat.js.
import { addTurns, answerNote, heartTurn, MAX_ABOUT, wholeAnswer, changeOffer, chatCards, CHATS_KEY, chatsFull, cleanChats, deleteChat, emptyOldChats, markKept, MAX_CARDS, mergeChats, openChat as goingOn, REST_MS, restoreChat, trashChat, trashedChats } from "../../models/orbit-chats.js";
import { orbitName } from "../../models/orbit-on.js";
import { answerAlone } from "../../models/orbit-alone.js";
import { WEEK_KEY, weekDue, weekStarts } from "../../models/orbit-week.js";
import { cardsTyped, mayAsk } from "../../models/orbit-words.js";
import { idStarts } from "../../models/card-pick.js";
import { db, uid } from "../../models/db.js";
import { shortId } from "../../models/note-links.js";
import { shortName } from "../../models/on-this-day.js";
import { noted, report } from "../../models/problems.js";
import { bestFirst, searchNotes } from "../../models/search.js";
import { state } from "../../models/state.js";
import { askOrbit } from "../../services/orbit.js";
import { notify, permissionState } from "../../services/reminders.js";
import { dayKey } from "../../utils/dates.js";
import { clockTime } from "../../utils/format.js";
import { haptic } from "../../utils/haptics.js";
import { cardWall } from "../../views/canvas/card-wall.js";
import { openDatePicker } from "../../views/components/datepicker.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { coarsePointer, computer, reduceMotion } from "../../views/media-queries.js";
import { arriving } from "../../views/orbit/arrive.js";
import { pokeOrbit, showOrbit } from "../../views/orbit/alive.js";
import { buildChat, emptyCards, SHOWN, filterList, paintFull, paintJump, paintList, paintName, paintPicked, paintQuoting, paintTalk, showPart } from "../../views/orbit/chat.js";
import { toggleFold } from "../../views/orbit/pieces.js";
import { go, parseHash } from "../route.js";
import { openSpaceSearch } from "../search.js";
import { faceNow, onOrbit, orbit, setMood, setUnread } from "./mood.js";
import { doOffer, giveHome, lastWeek, lostOffer, newNote, readNear, readyOffers } from "./offers.js";

const NEW = "new"; // the chat that has no message yet
let panel = null;
let box = null; // where the words are typed
let all = cleanChats(null);
let current = NEW;
let part = "talk";
let pending = null; // the question being answered: { chat, text, cards, about }
let trouble = null; // why the last one wasn't: { chat, text, signIn }
let pages = 0; // how many times older messages were asked for in this chat
let wall = null;
let back = null; // where a card was opened from: { hash, chat, top }
let closedAt = 0;
let inPage = false; // it fills its own page (#/chat), not a window over the app
let shelf = ""; // the list shows the "trash" or the "hearts"
let page = null; // the page it is on
let full = false; // it fills the whole window
let weekOn = false; // the weekly look back shows over a new chat
let fresh = ""; // the answer that just came: it comes in bit by bit, once
// In lists of found cards, by the offer's ID: the cards ticked, and whether the whole list is shown.
const ticks = new Map();
const opened = new Set();
let onToggle = () => {};
// What was typed and picked in each chat and not sent yet, and the answer it replies to (`about`), by the chat's ID.
const drafts = new Map();

const draftOf = (id) => drafts.get(id) || { text: "", cards: [], about: "" };
const chatNow = () => all.chats.find((c) => c.id === current) || null;
const resting = () => orbit.mood === "rest";

// ---- Kept chats ----

/** Changes the chats as they are kept now: another tab or a sync may have written since they were read. */
async function keep(change) {
	all = change(mergeChats(await db.getSetting(CHATS_KEY, null), all));
	await db.setSetting(CHATS_KEY, all);
}

async function readChats() {
	all = mergeChats(await db.getSetting(CHATS_KEY, null), all);
	// A chat past its days in the Trash goes for good.
	if (emptyOldChats(all) !== all) await keep(emptyOldChats).catch(noted("Old chats with Orbit could not be emptied from the Trash", { part: "Trash" }));
	if (current !== NEW && (!chatNow() || chatNow().trashedAt)) current = NEW; // deleted on another device
}

// ---- Drawing ----

const MOODS = { wait: "", think: "Thinking…", answer: "Here you go" };

function paintMood() {
	if (!panel || panel.hidden) return;
	paintName(panel);
	showOrbit(panel.querySelector(".orbit-chat__me"), faceNow());
	// Asleep: not to be poked. Its ring still turns.
	panel.querySelector(".orbit-chat__me").disabled = resting();
	panel.querySelector(".orbit-chat__mood").textContent = resting() ? `Resting until ${clockTime(new Date(orbit.until).toISOString())}` : MOODS[orbit.mood] || chatNow()?.title || "Ask about your cards";
	paintSend();
}

function paintSend() {
	const b = panel.querySelector(".orbit-chat__send");
	// While an answer is coming, the same button stops it.
	const stops = pending?.chat === current;
	b.classList.toggle("is-stop", stops);
	b.title = stops ? "Stop" : "Send";
	b.setAttribute("aria-label", b.title);
	b.disabled = !stops && (!!pending || !(box.value.trim() || draftOf(current).cards.length));
}

/** What a list of found cards shows for an offer (views/orbit/pieces.js). */
function listOf(offer) {
	// Cards for an Index start ticked, and the chat's seven are no limit there.
	if (offer.do === "gather") return { ticked: ticks.get(offer.id) || new Set(offer.found), all: opened.has(offer.id) };
	const had = new Set([...chatCards(chatNow()), ...draftOf(current).cards]);
	const ticked = new Set([...(ticks.get(offer.id) || [])].filter((id) => !had.has(id)));
	return { had, ticked, room: MAX_CARDS - had.size, all: opened.has(offer.id) };
}

/** Whether this answer can be seen right now: its chat is open and the app is in front. */
const watching = () => !!panel && !panel.hidden && part === "talk" && document.visibilityState === "visible";

function paint({ older = false, stay = false, to = "" } = {}) {
	if (orbit.unread && orbit.unread === current && watching()) setUnread("");
	const week = weekOn && !chatNow() && !pending ? lastWeek() : null;
	if (week) weekSeen();
	paintTalk(panel, { older, stay, to, week, fresh, list: listOf, pages, chat: chatNow(), pending: pending?.chat === current ? pending : null, trouble: trouble?.chat === current ? trouble : null });
	fresh = "";
	paintPicked(panel, draftOf(current).cards);
	paintQuoting(panel, draftOf(current).about);
	paintMood();
}

// ---- The weekly look back (models/orbit-week.js) ----

let weekKept = null;
async function readWeek() {
	try {
		weekKept = await db.getSetting(WEEK_KEY, null);
		weekOn = weekDue(weekKept);
		if (weekOn) await readNear();
	} catch (e) {
		report("The weekly look back could not be read", e, { level: "warn", part: "App" });
	}
}

function keepWeek(next) {
	weekKept = next;
	return db.setSetting(WEEK_KEY, next).catch(noted("The weekly look back could not be marked as seen", { part: "Saving" }));
}

/** Written down the first time it is drawn: the next one is a week from then. */
function weekSeen() {
	if (weekStarts(weekKept)) keepWeek({ at: new Date().toISOString() });
}

function skipWeek() {
	weekOn = false;
	keepWeek({ ...weekKept, skipped: true });
	repaint();
}

/** The box grows with what is typed, up to the CSS's max-height. */
function growBox() {
	box.style.height = "auto";
	box.style.height = `${box.scrollHeight}px`;
}

function show(next) {
	if (part === "pick" && next !== "pick") {
		wall?.stop();
		wall = null;
	}
	if (next === "talk" || next === "list") emptyCards(panel);
	part = next;
	showPart(panel, part);
}

function focusBox() {
	// On a phone the keyboard would cover half the chat before anything was read.
	if (!coarsePointer.matches) box.focus({ preventScroll: true });
}

/** Shows a chat; `to`: at that message of it. */
function openIn(id, to = "") {
	if (id !== current) pages = 0;
	current = id;
	// Far enough back for the message to be drawn.
	if (to) pages = Math.max(pages, Math.floor((chatNow().turns.length - 1 - chatNow().turns.findIndex((t) => t.id === to)) / SHOWN));
	box.value = draftOf(id).text;
	show("talk");
	growBox();
	paint({ to });
	focusBox();
}

// ---- Cards ----

function setPicked(cards) {
	drafts.set(current, { ...draftOf(current), cards });
	paintPicked(panel, cards);
	paintSend();
}

/** Adds cards to the next message: up to seven in a chat. Says whether they all fit. */
function addCards(ids) {
	const had = new Set([...chatCards(chatNow()), ...draftOf(current).cards]);
	const fresh = ids.filter((id) => !had.has(id));
	const room = MAX_CARDS - had.size;
	if (fresh.length > room) toast(`A chat holds ${MAX_CARDS} cards. Start a new chat for more.`);
	if (fresh.length && room > 0) setPicked([...draftOf(current).cards, ...fresh.slice(0, room)]);
	return fresh.length <= room;
}

function paintWall() {
	const typed = panel.querySelector("#orbit-find").value.trim();
	const list = panel.querySelector(".orbit-chat__wall");
	wall?.stop();
	const byId = typed ? state.notes.filter((n) => idStarts(n, typed)) : [];
	const found = [...new Set([...byId, ...bestFirst(searchNotes(state.notes, typed), typed)])].filter(mayAsk);
	if (found.length) {
		const had = new Set(chatCards(chatNow()));
		wall = cardWall(list, found, { picked: (id) => had.has(id) || draftOf(current).cards.includes(id) });
		return;
	}
	wall = null;
	const none = document.createElement("p");
	none.className = "orbit-chat__hello";
	none.textContent = typed ? "No cards found." : "No cards yet.";
	list.replaceChildren(none);
}

function paintDone() {
	const { length } = draftOf(current).cards;
	panel.querySelector('[data-do="picked"]').textContent = length ? `Done (${length})` : "Done";
}

/** Picks a card on the wall, or takes it off again. The wall stays, so more can be picked. */
function pickTile(tile) {
	const id = tile.dataset.card;
	const { cards } = draftOf(current);
	if (chatCards(chatNow()).includes(id)) return toast("This card is in the chat already");
	if (cards.includes(id)) setPicked(cards.filter((x) => x !== id));
	else if (!addCards([id])) return;
	haptic("tap");
	tile.setAttribute("aria-pressed", String(draftOf(current).cards.includes(id)));
	paintDone();
}

function openPicker() {
	show("pick");
	paintDone();
	panel.querySelector("#orbit-find").value = "";
	paintWall();
	if (!coarsePointer.matches) panel.querySelector("#orbit-find").focus({ preventScroll: true });
}

/** "Pick an Index" under a lost card. Through the Index pages' front door, which brings the styles of its sheets. */
async function pickIndex(id) {
	try {
		(await import("../indexes.js")).chooseIndexes(state.notes.filter((n) => n.id === id));
	} catch (e) {
		report("The list of Indexes could not open from Orbit's chat", e, { part: "Index" });
		toast("Could not open your Indexes. Please try again.");
	}
}

/** Opens a card of the chat itself. Closing it comes back to the chat, where it was. */
function openCard(id) {
	const from = { hash: location.hash, chat: current, top: panel.querySelector(".orbit-chat__talk").scrollTop };
	close();
	if (parseHash().path === `note/${id}`) return; // it is open behind the chat already
	back = from;
	go(`note/${id}`);
}

/** The address changed: the window closes, or opens again when a card opened from it was closed. */
function moved() {
	close();
	if (!back) return;
	// On its own page the router opens it (openPage).
	if (location.hash === back.hash) return inPage || parseHash().path === "chat" ? undefined : openChat();
	if (!parseHash().path.startsWith("note/")) back = null; // gone somewhere else
}

// ---- Asking ----

const TROUBLE = {
	needs_sign_in: "Sign in with Google to chat.",
	needs_age: "The chat needs the age check first. Sign in again to take it.",
	offline: "You're offline. Your message is still in the box.",
	busy: "Too many people are asking. Try again in a minute.",
	not_here: "The chat doesn't work in your country yet.",
	nokey: "The chat isn't set up on the server yet.",
	failed: "No answer came. Please try again.",
	get asleep() {
		return `${orbitName()} can't ask the AI until ${clockTime(new Date(orbit.until).toISOString())}. It can still find, count, sort and change cards by itself.`;
	},
};

/** What Orbit can answer by itself (models/orbit-alone.js), as askOrbit answers; null when it takes the AI. */
async function bySelf({ text, cards, chat }) {
	try {
		const got = answerAlone({ text, cards, chat, name: orbitName(), uid });
		if (!got) return null;
		const offers = await readyOffers(got.offers);
		// What it offers can't be done to this card: the AI may say why.
		return got.offers.length && !offers.length ? null : { ...got, offers, status: "ok" };
	} catch (e) {
		report("Orbit could not answer by itself, so the AI is asked", e, { level: "warn", part: "AI" });
		return null;
	}
}

/** Answers a message: by itself when it can, and with the AI for the rest or when told to (`ai`). */
async function answerTo({ text, about, cards, chat, ai, signal }) {
	// A reply is about what was said, which only the AI can read.
	const alone = ai || about ? null : await bySelf({ text, cards, chat });
	if (alone && (alone.sure || resting())) return alone;
	if (resting()) return { status: "asleep" };
	setMood("think");
	const got = await askOrbit({ question: text, about, cards, chat, signal });
	if (got.status === "resting") setMood("rest", got.until);
	// The AI can't be asked: what was found here is better than nothing.
	return alone && got.status !== "ok" && got.status !== "stopped" ? alone : got;
}

/** Sends what is in the box, or `said`: a quick reply that was tapped, or a question again for the AI (`ai`). What was being typed then stays. */
async function send(said = "", { ai = false } = {}) {
	if (pending) return;
	const typing = said && box.value;
	const text = said || box.value.trim();
	// A card's ID typed in the message brings the card along.
	if (!addCards(cardsTyped(text))) return;
	const { cards, about = "" } = draftOf(current);
	if (!text && !cards.length) return;
	if (chatsFull(all)) {
		trouble = { chat: current, text: FULL };
		return paint();
	}
	const asked = { id: uid(), who: "me", text, at: new Date().toISOString(), ...(cards.length ? { cards } : {}), ...(about ? { about } : {}) };
	const from = current;
	const chat = chatNow();
	pending = { chat: from, text, cards, about, since: Date.now(), stop: new AbortController() };
	trouble = null;
	drafts.delete(from);
	if (typing) drafts.set(from, { text: typing, cards: [] });
	box.value = typing || "";
	growBox();
	paint();
	haptic("tap");
	let got;
	try {
		got = await answerTo({ text, about, cards, chat, ai, signal: pending.stop.signal });
		if (got.status === "ok") {
			const id = from === NEW ? uid() : from;
			const offers = await readyOffers(got.offers).catch(noted("What Orbit offered could not be made ready", { part: "AI" }, []));
			const answer = { id: uid(), who: "orbit", text: got.answer, at: new Date().toISOString(), offers, replies: got.replies, ...(got.alone ? { alone: got.alone } : {}) };
			await keep((now) => addTurns(now, id, [asked, answer], got.notes));
			// Still looking at it: a chat that just got its first answer has its own ID now.
			if (current === from) current = id;
			fresh = answer.id;
			if (current !== id || !watching()) tellAnswer(id);
			const typed = drafts.get(from);
			if (typed && id !== from) {
				drafts.delete(from);
				if (current === id) drafts.set(id, typed);
				else drafts.set(from, typed);
			}
		}
	} catch (e) {
		report("A message to Orbit did not finish", e, { part: "AI" });
		got = { status: "failed" };
	}
	pending = null;
	if (got.status !== "ok") {
		// Back in the box, under anything typed in the meantime.
		const typed = draftOf(from);
		drafts.set(from, { about: typed.about || about, text: [text, typed.text].filter(Boolean).join("\n"), cards: [...new Set([...cards, ...typed.cards])].slice(0, MAX_CARDS) });
		if (got.status !== "resting" && got.status !== "stopped") trouble = { chat: from, retry: !["not_here", "nokey", "asleep"].includes(got.status), text: TROUBLE[got.status] || TROUBLE.failed, signIn: got.status === "needs_sign_in" || got.status === "needs_age" };
		if (current === from) {
			box.value = drafts.get(from).text;
			growBox();
		}
	}
	// Asleep, it stays so: what it did by itself needs no messages.
	if (!resting()) setMood(got.status === "ok" ? "answer" : "wait");
	paint();
	if (part === "list") drawList();
}

/** Asks the AI what Orbit answered by itself: it may have read the question wrong. */
function askAgain(turnId) {
	const turns = chatNow()?.turns || [];
	const asked = turns.slice(0, turns.findIndex((t) => t.id === turnId)).findLast((t) => t.who === "me");
	if (asked) send(asked.text, { ai: true });
}

/** An answer nobody is looking at: the red dot, and a notification when the app is away and the person wants one. */
function tellAnswer(id) {
	setUnread(id);
	if (orbit.look.tell && document.visibilityState === "hidden" && permissionState() === "granted") notify("Your answer is ready.", "sy-orbit", orbitName());
}

const FULL = "Your chats are full. Delete some old ones and empty their Trash to go on.";

/** Cards in no Index, found by the app itself: nothing is sent, and no message is used up. `only`: of these cards. */
async function findLost(only = null) {
	if (pending) return;
	if (chatsFull(all)) {
		trouble = { chat: current, text: FULL };
		return paint();
	}
	const from = current;
	const at = new Date().toISOString();
	try {
		const offers = [await lostOffer({ id: uid(), do: "lost" }, only)];
		const id = from === NEW ? uid() : from;
		const answer = { id: uid(), who: "orbit", text: "These cards sit in no Index. Give each one a home.", at, offers, alone: "yes" };
		await keep((now) => addTurns(now, id, [{ id: uid(), who: "me", text: only ? "Find a home for this week's cards" : "Find lost cards", at }, answer]));
		if (current !== from) return;
		// What was being typed comes along.
		if (id !== from && drafts.has(from)) drafts.set(id, drafts.get(from));
		if (id !== from) drafts.delete(from);
		current = id;
		fresh = answer.id;
		paint();
		focusBox();
	} catch (e) {
		report("The cards in no Index could not be looked for", e, { part: "Index" });
		toast("That did not work. Please try again.");
	}
}

const offerOf = (id) => chatNow()?.turns.flatMap((t) => t.offers || []).find((o) => o.id === id);

/** Draws the talk again after a change in it, and puts the keyboard on `next`, since the button it was on is gone. */
function repaint(next = "") {
	if (panel.hidden || part !== "talk") return;
	paint({ stay: true });
	(next && panel.querySelector(next) || panel.querySelector(".orbit-chat__talk")).focus({ preventScroll: true });
}

/** Puts a lost card in the Index that fits it. */
async function putHome(b) {
	const { home, index } = b.dataset;
	b.disabled = true;
	try {
		await giveHome(home, index, () => repaint());
		haptic("success");
	} catch (e) {
		report("A card could not be put in an Index", e, { part: "Index" });
		toast("That did not work. Please try again.");
	}
	repaint("[data-home]");
}

const turnOf = (id) => chatNow()?.turns.find((t) => t.id === id);
/** A card Orbit found, as `say` puts it; "" when it is gone or kept private by now. */
function cardName(id, say) {
	const n = state.notes.find((x) => x.id === id);
	return mayAsk(n) ? say(n) : "";
}

/** Puts a heart on an answer or takes it off, in its chat or from the list of hearts. */
async function heart(b) {
	const chatId = b.dataset.in || current;
	const on = b.getAttribute("aria-pressed") !== "true";
	const change = (now) => heartTurn(now, chatId, b.dataset.heart, on);
	if (b.dataset.in) return changeList(change, "The heart was not taken off. Please try again.");
	try {
		await keep(change);
		haptic("tap");
		if (current === chatId) repaint(`[data-heart="${CSS.escape(b.dataset.heart)}"]`);
	} catch (e) {
		report("A heart on an answer could not be saved", e, { part: "Saving" });
		toast("That was not saved. Please try again.");
	}
}

/** Replies to an answer: in this chat, or in a new one that starts with it. */
function quote(turnId, chatId) {
	const turn = turnOf(turnId);
	if (!turn) return;
	drafts.set(chatId, { ...draftOf(chatId), about: turn.text.slice(0, MAX_ABOUT) });
	if (chatId !== current) openIn(chatId);
	else paintQuoting(panel, turn.text);
	box.focus({ preventScroll: true }); // on a phone too: a reply is typed right away
}

function setFull(on) {
	full = on;
	const talk = panel.querySelector(".orbit-chat__talk");
	const at = talk.scrollTop;
	// Its page sits in a box that holds anything fixed inside it, so it leaves that box meanwhile.
	if (inPage) (on ? document.body : page).append(panel);
	paintFull(panel, on);
	document.getElementById("app").inert = on || (!inPage && !computer.matches);
	talk.scrollTop = at;
	panel.querySelector('[data-do="full"]').focus({ preventScroll: true });
}

/** Keeps an answer as a note, linked to the cards the chat had by then. */
async function keepAnswer(b) {
	const chat = chatNow();
	const i = chat?.turns.findIndex((t) => t.id === b.dataset.keep) ?? -1;
	if (i < 0 || b.disabled) return;
	b.disabled = true;
	try {
		const cards = chatCards({ turns: chat.turns.slice(0, i) }).map((id) => state.notes.find((n) => n.id === id)).filter(mayAsk);
		const id = await newNote(answerNote(chat, chat.turns[i].id, cards.map(shortId), (found) => cardName(found, (n) => `[[${shortId(n)}]]`)));
		await keep((now) => markKept(now, chat.id, chat.turns[i].id, id));
		haptic("success");
		toast("Saved as a note");
		if (current === chat.id) repaint(`[data-open-card="${CSS.escape(id)}"]`);
	} catch (e) {
		report("An answer could not be kept as a note", e, { part: "Saving" });
		b.disabled = false;
		toast("It was not kept. Please try again.");
	}
}

/** Another day for a card to come back, before it is set. */
function otherDay(b) {
	const offer = offerOf(b.dataset.day);
	if (!offer) return;
	const chat = current;
	const [y, m, d] = offer.day.split("-").map(Number);
	openDatePicker({
		date: new Date(Math.max(new Date(y, m - 1, d), Date.now())),
		future: true,
		onSave: async (when) => {
			await keep((now) => changeOffer(now, chat, offer.id, { day: dayKey(when) }));
			if (current === chat) repaint(`[data-act="${CSS.escape(offer.id)}"]`);
		},
	});
}

/** Does what an offer's button says, and keeps that it is done. */
async function act(button) {
	let offer = offerOf(button.dataset.act);
	if (!offer || offer.done || button.disabled) return;
	const chat = current;
	const mark = async (done) => {
		// The Index's list keeps only the cards that went in.
		await keep((now) => changeOffer(now, chat, offer.id, { done, ...(offer.do === "gather" && done ? { found: offer.cards } : {}) }));
		if (current === chat && part === "talk") paint({ stay: true });
	};
	button.disabled = true;
	if (offer.do === "gather") offer = { ...offer, cards: offer.found.filter((id) => listOf(offer).ticked.has(id)) };
	try {
		const done = await doOffer(offer, () => mark(""));
		if (done) {
			haptic("success");
			await mark(done);
		} else button.disabled = false;
	} catch (e) {
		report("What Orbit offered could not be done", e, { part: "AI" });
		button.disabled = false;
		toast("That did not work. Please try again.");
	}
}

/** Adds cards from a list Orbit found: the ticked ones, or as many as fit from the top. */
function addFound(offerId) {
	const offer = offerOf(offerId);
	if (!offer) return;
	const { had, ticked, room } = listOf(offer);
	const pick = ticked.size ? [...ticked] : (offer.found || []).filter((id) => !had.has(id) && mayAsk(state.notes.find((n) => n.id === id))).slice(0, room);
	ticks.delete(offerId);
	addCards(pick);
	haptic("tap");
	paint({ stay: true });
	focusBox();
}

const copyCode = (b) => copyText(b.closest(".orbit-code").querySelector("code").textContent);

async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		toast("Copied");
	} catch (e) {
		report("Words from Orbit could not be copied", e, { level: "warn", part: "App" });
		toast("This browser did not let it be copied");
	}
}

// ---- The list ----

const drawList = () => paintList(panel, all, current, { shelf, unread: orbit.unread });

/** Changes the kept chats from the list and draws it again; says so when it could not. */
async function changeList(change, failed) {
	try {
		await keep(change);
	} catch (e) {
		report("A change to the chats with Orbit could not be saved", e, { part: "Saving" });
		toast(failed);
		return false;
	}
	drawList();
	(panel.querySelector(".orbit-chat__list button") || panel.querySelector('[data-do="new"]')).focus({ preventScroll: true });
	return true;
}

function askForever(title, ids) {
	showSheet({
		tone: "danger",
		title,
		text: "This can't be undone.",
		actions: [
			{ label: "Delete forever", style: "white", onClick: () => changeList((now) => ids.reduce((left, id) => deleteChat(left, id), now), "It was not deleted. Please try again.") },
			{ label: "Cancel", style: "ghost" },
		],
	});
}

async function remove(id) {
	const chat = all.chats.find((c) => c.id === id);
	if (!chat || pending?.chat === id) return pending && toast("An answer is still coming in this chat");
	if (!(await changeList((now) => trashChat(now, id), "The chat was not deleted. Please try again."))) return;
	if (orbit.unread === id) setUnread("");
	if (current === id) {
		current = NEW;
		box.value = draftOf(NEW).text;
		paint();
	}
	toast("Chat moved to Trash", undefined, {
		label: "Undo",
		onClick: async () => {
			await keep((now) => restoreChat(now, id));
			if (part === "list") drawList();
		},
	});
}

// ---- Opening and closing ----

const DO = {
	list: () => {
		if (part === "list") return openIn(current);
		shelf = "";
		drawList();
		show("list");
	},
	hearts: () => {
		shelf = "hearts";
		drawList();
		panel.querySelector('[data-do="untrash"]').focus({ preventScroll: true });
	},
	full: () => setFull(!full),
	unquote: () => {
		drafts.set(current, { ...draftOf(current), about: "" });
		paintQuoting(panel);
		focusBox();
	},
	trash: () => {
		shelf = "trash";
		drawList();
		panel.querySelector('[data-do="untrash"]').focus({ preventScroll: true });
	},
	untrash: () => {
		shelf = "";
		drawList();
		panel.querySelector(".orbit-chat__list button")?.focus({ preventScroll: true });
	},
	empty: () => askForever("Empty the Trash?", trashedChats(all).map((c) => c.id)),
	copy: copyCode,
	lost: () => findLost(),
	"week-lost": () => findLost(new Set((lastWeek()?.cards || []).map((n) => n.id))),
	"week-skip": skipWeek,
	new: () => openIn(NEW),
	again: () => send(),
	jump: () => {
		const talk = panel.querySelector(".orbit-chat__talk");
		talk.focus({ preventScroll: true });
		talk.scrollTo({ top: talk.scrollHeight, behavior: reduceMotion.matches ? "auto" : "smooth" });
	},
	close: () => close(),
	poke: () => pokeOrbit(panel.querySelector(".orbit-chat__me")),
	older: () => {
		pages++;
		paint({ older: true });
		panel.querySelector(".orbit-chat__talk").focus({ preventScroll: true });
	},
	pick: openPicker,
	picked: () => openIn(current),
	"sign-in": async () => (await import("../account.js")).signInWithGoogle(),
};

function close() {
	// Its own page stays; the address takes it away (leavePage).
	if (!panel || panel.hidden || inPage) return;
	closedAt = Date.now();
	if (part !== "talk") show("talk");
	if (full) setFull(false);
	panel.hidden = true;
	document.getElementById("app").inert = false;
	onToggle(false);
}

/** A tap outside makes it small again; what was typed and picked stays. */
function outside(e) {
	// A menu, a sheet or the Undo toast over the chat is not outside it.
	if (inPage || full || panel.hidden || panel.contains(e.target) || e.target.closest?.(".sheet, .sheet-backdrop, .toast, .pop, .msheet, .msheet-back, .orbit-fab")) return;
	close();
}

function build() {
	panel = buildChat();
	box = panel.querySelector("textarea");
	panel.addEventListener("click", (e) => {
		const b = e.target.closest("button");
		if (b?.dataset.do) return DO[b.dataset.do](b);
		if (b?.dataset.chat) return openIn(b.dataset.chat, b.dataset.turn);
		if (b?.dataset.heart) return heart(b);
		if (b?.dataset.quote) return quote(b.dataset.quote, current);
		if (b?.dataset.fork) return quote(b.dataset.fork, NEW);
		if (b?.dataset.fold) return toggleFold(b);
		if (b?.dataset.del) return remove(b.dataset.del);
		if (b?.dataset.restore) return changeList((now) => restoreChat(now, b.dataset.restore), "The chat was not restored. Please try again.");
		if (b?.dataset.forever) return askForever("Delete this chat forever?", [b.dataset.forever]);
		if (b?.dataset.reply) return send(b.dataset.reply);
		if (b?.dataset.ai) return askAgain(b.dataset.ai);
		if (b?.dataset.act) return act(b);
		if (b?.dataset.add) return addFound(b.dataset.add);
		if (b?.dataset.keep) return keepAnswer(b);
		if (b?.dataset.copy) return copyText(wholeAnswer(turnOf(b.dataset.copy), (id) => cardName(id, shortName)));
		if (b?.dataset.home) return putHome(b);
		if (b?.dataset.day) return otherDay(b);
		if (b?.dataset.choose) return pickIndex(b.dataset.choose);
		if (b?.dataset.more) {
			opened.add(b.dataset.more);
			return paint({ stay: true });
		}
		if (b?.dataset.less) {
			opened.delete(b.dataset.less);
			return paint({ stay: true });
		}
		if (b?.dataset.see) {
			close();
			return openSpaceSearch(b.dataset.see);
		}
		if (b?.dataset.openCard) return openCard(b.dataset.openCard);
		if (b?.dataset.openIndex) {
			close();
			return go(`index/${b.dataset.openIndex}`);
		}
		if (b?.dataset.look) return openCard(b.dataset.look);
		if (b?.dataset.off) return setPicked(draftOf(current).cards.filter((id) => id !== b.dataset.off));
		const tile = e.target.closest(".cv-wall .tile");
		if (tile) return pickTile(tile);
		// A tap on an answer still coming in shows the rest of it at once.
		const talk = e.target.closest(".orbit-chat__talk");
		if (talk && !b && arriving(talk)) paint({ stay: true });
	});
	panel.addEventListener("change", (e) => {
		const { tick, offer } = e.target.dataset;
		if (!tick) return;
		const picked = new Set(ticks.get(offer) || (offerOf(offer)?.do === "gather" ? offerOf(offer).found : []));
		if (e.target.checked) picked.add(tick);
		else picked.delete(tick);
		ticks.set(offer, picked);
		paint({ stay: true });
		panel.querySelector(`[data-tick="${CSS.escape(tick)}"][data-offer="${CSS.escape(offer)}"]`)?.focus({ preventScroll: true });
	});
	// A tile on the wall is not a <button> (its face holds blocks of its own), so the keys are heard here.
	panel.addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (part !== "talk") openIn(current);
			else if (full) setFull(false);
			else close();
			return;
		}
		const tile = e.target.closest(".cv-wall .tile");
		if (!tile || (e.key !== "Enter" && e.key !== " ")) return;
		e.preventDefault();
		tile.click();
	});
	panel.querySelector(".orbit-chat__box").addEventListener("submit", (e) => {
		e.preventDefault();
		if (pending?.chat !== current) send();
		// The second click of a double click on Send is not a Stop.
		else if (Date.now() - pending.since > 600) pending.stop.abort();
	});
	panel.querySelector(".orbit-chat__talk").addEventListener("scroll", () => paintJump(panel), { passive: true });
	panel.querySelector(".orbit-chat__list").addEventListener("input", (e) => e.target.id === "orbit-find-chat" && filterList(panel, all, e.target.value));
	box.addEventListener("input", () => {
		drafts.set(current, { ...draftOf(current), text: box.value });
		growBox();
		paintSend();
	});
	box.addEventListener("keydown", (e) => {
		// Enter sends, as in any chat; Shift+Enter is a new line, and so is Enter on a phone's keyboard.
		if (e.key !== "Enter" || e.shiftKey || e.isComposing || coarsePointer.matches) return;
		e.preventDefault();
		send();
	});
	let typing = 0;
	panel.querySelector("#orbit-find").addEventListener("input", () => {
		clearTimeout(typing);
		typing = setTimeout(() => part === "pick" && paintWall(), 120);
	});
	// A card that got its Index in a sheet shows it here.
	document.addEventListener("sheet:closed", () => !panel.hidden && part === "talk" && paint({ stay: true }));
	document.addEventListener("pointerdown", outside, true);
	window.addEventListener("hashchange", moved);
	window.addEventListener("sy-settings-synced", async (e) => {
		if (!e.detail?.includes(CHATS_KEY)) return;
		await readChats();
		if (part === "list") drawList();
		else if (part === "talk") paint({ stay: true });
	});
	// Back in the app, with the answer in front of them: it is seen.
	document.addEventListener("visibilitychange", () => orbit.unread === current && watching() && setUnread(""));
	onOrbit(paintMood);
}

/** Shows the chat on its own page, in `host` (#/chat, a main tab), where it was left. */
export async function openPage(host) {
	if (!panel) build();
	if (inPage && (full || (panel.parentElement === host && !panel.hidden))) return;
	close();
	inPage = true;
	page = host;
	host.append(panel);
	await openChat();
}

/** Its page was left: the next time it opens, it may be a window over the app again. */
export function leavePage() {
	if (!inPage) return;
	if (full) setFull(false);
	inPage = false;
	closedAt = Date.now();
	if (part !== "talk") show("talk");
	panel.hidden = true;
	panel.classList.remove("orbit-chat--page");
	document.body.append(panel);
}

/** Opens the chat where it was left; after three hours, or for a card asked about, a new one; at the answer not seen yet, if there is one. */
export async function openChat({ cardId = "", onToggle: toggle } = {}) {
	if (!panel) build();
	if (toggle) onToggle = toggle;
	await Promise.all([readChats(), readWeek()]);
	if (cardId) {
		current = NEW;
		drafts.set(NEW, { text: draftOf(NEW).text, cards: [cardId] });
	} else if (orbit.unread && all.chats.some((c) => c.id === orbit.unread && !c.trashedAt)) current = orbit.unread;
	else if (pending) current = pending.chat;
	else if (current === NEW || Date.now() - closedAt > REST_MS) current = draftOf(NEW).text || draftOf(NEW).cards.length || draftOf(NEW).about ? NEW : goingOn(all)?.id || NEW;
	if (inPage && parseHash().path !== "chat") return; // left while the chats were read
	panel.hidden = false;
	panel.classList.toggle("orbit-chat--page", inPage);
	// Full screen on a phone: what is behind it can't be reached until it closes.
	panel.setAttribute("role", inPage ? "region" : "dialog");
	if (inPage) panel.removeAttribute("aria-modal");
	else panel.setAttribute("aria-modal", String(!computer.matches));
	document.getElementById("app").inert = !inPage && !computer.matches;
	if (!inPage) onToggle(true);
	openIn(current);
	// After a card: where the reading was, once openIn has gone to the newest message.
	const at = back?.hash === location.hash && back.chat === current ? back.top : null;
	back = null;
	if (at !== null) requestAnimationFrame(() => (panel.querySelector(".orbit-chat__talk").scrollTop = at));
	paintMood();
	if (coarsePointer.matches && !inPage) panel.focus({ preventScroll: true });
}
