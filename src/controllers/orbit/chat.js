// Orbit's chat: opening and closing it, writing, adding cards, the list of chats and
// deleting one. What is kept: models/orbit-chats.js; how it is drawn: views/orbit/chat.js.
import { bringBackChat, addTurns, chatCards, CHATS_KEY, chatsFull, cleanChats, deleteChat, MAX_CARDS, mergeChats, openChat as goingOn, REST_MS } from "../../models/orbit-chats.js";
import { cardsTyped, mayAsk } from "../../models/orbit-words.js";
import { idStarts } from "../../models/card-pick.js";
import { db, uid } from "../../models/db.js";
import { byActivity } from "../../models/note.js";
import { report } from "../../models/problems.js";
import { searchNotes } from "../../models/search.js";
import { state } from "../../models/state.js";
import { askOrbit } from "../../services/orbit.js";
import { clockTime } from "../../utils/format.js";
import { haptic } from "../../utils/haptics.js";
import { cardWall } from "../../views/canvas/card-wall.js";
import { toast } from "../../views/components/sheet.js";
import { coarsePointer, computer } from "../../views/media-queries.js";
import { pokeOrbit, showOrbit } from "../../views/orbit/alive.js";
import { buildChat, emptyCards, paintCard, paintList, paintPicked, paintTalk, showPart } from "../../views/orbit/chat.js";
import { renderThread } from "../../views/thread/thread.js";
import { tickOnCard } from "../card-tick.js";
import { go } from "../route.js";
import { faceNow, onOrbit, orbit, setMood } from "./mood.js";

const NEW = "new"; // the chat that has no message yet
let panel = null;
let box = null; // where the words are typed
let all = cleanChats(null);
let current = NEW;
let part = "talk";
let pending = null; // the question being answered: { chat, text, cards }
let trouble = null; // why the last one wasn't: { chat, text, signIn }
let pages = 0; // how many times older messages were asked for in this chat
let wall = null;
let seen = ""; // the card being looked at
let closedAt = 0;
let onToggle = () => {};
// What was typed and picked in each chat and not sent yet, by the chat's ID.
const drafts = new Map();

const draftOf = (id) => drafts.get(id) || { text: "", cards: [] };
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
	if (current !== NEW && !chatNow()) current = NEW; // deleted on another device
}

// ---- Drawing ----

const MOODS = { wait: "Ask about your cards", think: "Thinking…", answer: "Here you go" };

function paintMood() {
	if (!panel || panel.hidden) return;
	showOrbit(panel.querySelector(".orbit-chat__me"), faceNow());
	// Asleep: not to be poked. Its ring still turns.
	panel.querySelector(".orbit-chat__me").disabled = resting();
	panel.querySelector(".orbit-chat__mood").textContent = resting() ? `Resting until ${clockTime(new Date(orbit.until).toISOString())}` : MOODS[orbit.mood];
	paintSend();
}

function paintSend() {
	panel.querySelector(".orbit-chat__send").disabled = resting() || !!pending || !(box.value.trim() || draftOf(current).cards.length);
}

function paint({ older = false } = {}) {
	paintTalk(panel, { older, pages, chat: chatNow(), pending: pending?.chat === current ? pending : null, trouble: trouble?.chat === current ? trouble : null });
	paintPicked(panel, draftOf(current).cards);
	paintSend();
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

function openIn(id) {
	if (id !== current) pages = 0;
	current = id;
	box.value = draftOf(id).text;
	show("talk");
	growBox();
	paint();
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
	const found = [...new Set([...byId, ...searchNotes(state.notes, typed).sort(byActivity)])].filter(mayAsk);
	if (found.length) {
		wall = cardWall(list, found);
		return;
	}
	wall = null;
	const none = document.createElement("p");
	none.className = "orbit-chat__hello";
	none.textContent = typed ? "No cards found." : "No cards yet.";
	list.replaceChildren(none);
}

function openPicker() {
	show("pick");
	panel.querySelector("#orbit-find").value = "";
	paintWall();
	if (!coarsePointer.matches) panel.querySelector("#orbit-find").focus({ preventScroll: true });
}

function preview(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n) return;
	seen = id;
	paintCard(panel, n);
	show("see");
	panel.querySelector('[data-do="back"]').focus({ preventScroll: true });
}

// ---- Asking ----

const TROUBLE = {
	needs_sign_in: "Sign in with Google to chat with Orbit.",
	needs_age: "Orbit needs the age check first. Sign in again to take it.",
	offline: "You're offline. Your message is still in the box.",
	busy: "Orbit is busy. Try again in a minute.",
	not_here: "Orbit can't answer in your country yet.",
	nokey: "Orbit isn't set up on the server yet.",
	failed: "Orbit couldn't answer. Please try again.",
};

async function send() {
	if (pending || resting()) return;
	const text = box.value.trim();
	// A card's ID typed in the message brings the card along.
	if (!addCards(cardsTyped(text))) return;
	const { cards } = draftOf(current);
	if (!text && !cards.length) return;
	if (chatsFull(all)) {
		trouble = { chat: current, text: "Your chats are full. Delete some old ones to go on." };
		return paint();
	}
	const asked = { id: uid(), who: "me", text, at: new Date().toISOString(), ...(cards.length ? { cards } : {}) };
	const from = current;
	const chat = chatNow();
	pending = { chat: from, text, cards };
	trouble = null;
	drafts.delete(from);
	box.value = "";
	growBox();
	paint();
	setMood("think");
	haptic("tap");
	let got;
	try {
		got = await askOrbit({ question: text, cards, chat });
		if (got.status === "ok") {
			const id = from === NEW ? uid() : from;
			const answer = { id: uid(), who: "orbit", text: got.answer, at: new Date().toISOString() };
			await keep((now) => addTurns(now, id, [asked, answer], got.notes));
			// Still looking at it: a chat that just got its first answer has its own ID now.
			if (current === from) current = id;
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
		drafts.set(from, { text: [text, typed.text].filter(Boolean).join("\n"), cards: [...new Set([...cards, ...typed.cards])].slice(0, MAX_CARDS) });
		if (got.status !== "resting") trouble = { chat: from, text: TROUBLE[got.status] || TROUBLE.failed, signIn: got.status === "needs_sign_in" || got.status === "needs_age" };
		if (current === from) {
			box.value = drafts.get(from).text;
			growBox();
		}
	}
	setMood(got.status === "ok" ? "answer" : got.status === "resting" ? "rest" : "wait", got.until);
	paint();
	if (part === "list") paintList(panel, all, current);
}

// ---- The list ----

async function remove(id) {
	const chat = all.chats.find((c) => c.id === id);
	if (!chat || pending?.chat === id) return pending && toast("Orbit is still answering in this chat");
	try {
		await keep((now) => deleteChat(now, id));
	} catch (e) {
		report("A chat with Orbit could not be deleted", e, { part: "Saving" });
		return toast("The chat was not deleted. Please try again.");
	}
	if (current === id) {
		current = NEW;
		box.value = draftOf(NEW).text;
		paint();
	}
	paintList(panel, all, current);
	// The list was drawn again: focus goes to its first chat, or to New chat.
	(panel.querySelector("[data-chat]") || panel.querySelector('[data-do="new"]')).focus({ preventScroll: true });
	toast("Chat deleted", undefined, {
		label: "Undo",
		onClick: async () => {
			await keep((now) => bringBackChat(now, chat));
			paintList(panel, all, current);
		},
	});
}

// ---- Opening and closing ----

const DO = {
	list: () => {
		if (part === "list") return openIn(current);
		paintList(panel, all, current);
		show("list");
	},
	new: () => openIn(NEW),
	close: () => close(),
	poke: () => pokeOrbit(panel.querySelector(".orbit-chat__me")),
	older: () => {
		pages++;
		paint({ older: true });
		panel.querySelector(".orbit-chat__talk").focus({ preventScroll: true });
	},
	pick: openPicker,
	picked: () => openIn(current),
	back: () => openIn(current),
	"open-card": () => {
		close();
		go(`note/${seen}`);
	},
	"sign-in": async () => (await import("../account.js")).signInWithGoogle(),
};

function close() {
	if (!panel || panel.hidden) return;
	closedAt = Date.now();
	if (part !== "talk") show("talk");
	panel.hidden = true;
	document.getElementById("app").inert = false;
	onToggle(false);
}

/** A tap outside makes it small again; what was typed and picked stays. */
function outside(e) {
	// A menu, a sheet or the Undo toast over the chat is not outside it.
	if (panel.hidden || panel.contains(e.target) || e.target.closest?.(".sheet, .sheet-backdrop, .toast, .pop, .msheet, .msheet-back, .orbit-fab")) return;
	close();
}

function build() {
	panel = buildChat();
	box = panel.querySelector("textarea");
	panel.addEventListener("click", (e) => {
		const b = e.target.closest("button");
		if (b?.dataset.do) return DO[b.dataset.do]();
		if (b?.dataset.chat) return openIn(b.dataset.chat);
		if (b?.dataset.del) return remove(b.dataset.del);
		if (b?.dataset.look) return preview(b.dataset.look);
		if (b?.dataset.off) return setPicked(draftOf(current).cards.filter((id) => id !== b.dataset.off));
		const tile = e.target.closest(".cv-wall .tile");
		if (tile && addCards([tile.dataset.card])) openIn(current);
	});
	// A tile on the wall is not a <button> (its face holds blocks of its own), so the keys are heard here.
	panel.addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (part === "talk") close();
			else openIn(current);
			return;
		}
		const tile = e.target.closest(".cv-wall .tile");
		if (!tile || (e.key !== "Enter" && e.key !== " ")) return;
		e.preventDefault();
		tile.click();
	});
	// In the card looked at, only its checkboxes do anything.
	const card = panel.querySelector(".orbit-chat__card");
	card.addEventListener("click", async (e) => {
		const tick = e.target.closest('.card__body input[type="checkbox"]');
		if (!tick) return e.preventDefault();
		await tickOnCard(tick);
		renderThread({ keepScroll: true });
	});
	panel.querySelector(".orbit-chat__box").addEventListener("submit", (e) => {
		e.preventDefault();
		send();
	});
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
	document.addEventListener("pointerdown", outside, true);
	window.addEventListener("hashchange", close);
	window.addEventListener("sy-settings-synced", async (e) => {
		if (!e.detail?.includes(CHATS_KEY)) return;
		await readChats();
		if (part === "list") paintList(panel, all, current);
		else if (part === "talk") paint();
	});
	onOrbit(paintMood);
}

/** Opens the chat where it was left; after three hours, or for a card asked about, a new one. */
export async function openChat({ cardId = "", onToggle: toggle } = {}) {
	if (!panel) build();
	if (toggle) onToggle = toggle;
	await readChats();
	if (cardId) {
		current = NEW;
		drafts.set(NEW, { text: draftOf(NEW).text, cards: [cardId] });
	} else if (pending) current = pending.chat;
	else if (current === NEW || Date.now() - closedAt > REST_MS) current = draftOf(NEW).text || draftOf(NEW).cards.length ? NEW : goingOn(all)?.id || NEW;
	panel.hidden = false;
	// Full screen on a phone: what is behind it can't be reached until it closes.
	panel.setAttribute("aria-modal", String(!computer.matches));
	document.getElementById("app").inert = !computer.matches;
	onToggle(true);
	openIn(current);
	paintMood();
	if (coarsePointer.matches) panel.focus({ preventScroll: true });
}
