// Orbit's chat: opening and closing it, writing, adding cards, the list of chats and
// deleting one. What is kept: models/orbit-chats.js; how it is drawn: views/orbit/chat.js.
import { addTurns, changeOffer, chatCards, CHATS_KEY, chatsFull, cleanChats, deleteChat, emptyOldChats, MAX_CARDS, mergeChats, openChat as goingOn, REST_MS, restoreChat, trashChat, trashedChats } from "../../models/orbit-chats.js";
import { orbitName } from "../../models/orbit-on.js";
import { cardsTyped, mayAsk } from "../../models/orbit-words.js";
import { idStarts } from "../../models/card-pick.js";
import { db, uid } from "../../models/db.js";
import { byActivity } from "../../models/note.js";
import { noted, report } from "../../models/problems.js";
import { searchNotes } from "../../models/search.js";
import { state } from "../../models/state.js";
import { askOrbit } from "../../services/orbit.js";
import { notify, permissionState } from "../../services/reminders.js";
import { clockTime } from "../../utils/format.js";
import { haptic } from "../../utils/haptics.js";
import { cardWall } from "../../views/canvas/card-wall.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { coarsePointer, computer } from "../../views/media-queries.js";
import { pokeOrbit, showOrbit } from "../../views/orbit/alive.js";
import { buildChat, emptyCards, paintCard, paintList, paintName, paintPicked, paintTalk, showPart } from "../../views/orbit/chat.js";
import { renderThread } from "../../views/thread/thread.js";
import { tickOnCard } from "../card-tick.js";
import { go, parseHash } from "../route.js";
import { openSpaceSearch } from "../search.js";
import { faceNow, onOrbit, orbit, setMood, setUnread } from "./mood.js";
import { doOffer, readyOffers } from "./offers.js";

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
let inPage = false; // it fills its own page (#/chat), not a window over the app
let inTrash = false; // the list shows the Trash
let fresh = ""; // the answer that just came: its words fade in once
// In lists of found cards, by the offer's ID: the cards ticked, and whether the whole list is shown.
const ticks = new Map();
const opened = new Set();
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
	// A chat past its days in the Trash goes for good.
	if (emptyOldChats(all) !== all) await keep(emptyOldChats).catch(noted("Old chats with Orbit could not be emptied from the Trash", { part: "Trash" }));
	if (current !== NEW && (!chatNow() || chatNow().trashedAt)) current = NEW; // deleted on another device
}

// ---- Drawing ----

const MOODS = { wait: "Ask about your cards", think: "Thinking…", answer: "Here you go" };

function paintMood() {
	if (!panel || panel.hidden) return;
	paintName(panel);
	showOrbit(panel.querySelector(".orbit-chat__me"), faceNow());
	// Asleep: not to be poked. Its ring still turns.
	panel.querySelector(".orbit-chat__me").disabled = resting();
	panel.querySelector(".orbit-chat__mood").textContent = resting() ? `Resting until ${clockTime(new Date(orbit.until).toISOString())}` : MOODS[orbit.mood];
	paintSend();
}

function paintSend() {
	panel.querySelector(".orbit-chat__send").disabled = resting() || !!pending || !(box.value.trim() || draftOf(current).cards.length);
}

/** What a list of found cards shows for an offer (views/orbit/pieces.js). */
function listOf(offer) {
	const had = new Set([...chatCards(chatNow()), ...draftOf(current).cards]);
	const ticked = new Set([...(ticks.get(offer.id) || [])].filter((id) => !had.has(id)));
	return { had, ticked, room: MAX_CARDS - had.size, all: opened.has(offer.id) };
}

/** Whether this answer can be seen right now: its chat is open and the app is in front. */
const watching = () => !!panel && !panel.hidden && part === "talk" && document.visibilityState === "visible";

function paint({ older = false, stay = false } = {}) {
	if (orbit.unread && orbit.unread === current && watching()) setUnread("");
	paintTalk(panel, { older, stay, fresh, list: listOf, pages, chat: chatNow(), pending: pending?.chat === current ? pending : null, trouble: trouble?.chat === current ? trouble : null });
	fresh = "";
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
	needs_sign_in: "Sign in with Google to chat.",
	needs_age: "The chat needs the age check first. Sign in again to take it.",
	offline: "You're offline. Your message is still in the box.",
	busy: "Too many people are asking. Try again in a minute.",
	not_here: "The chat doesn't work in your country yet.",
	nokey: "The chat isn't set up on the server yet.",
	failed: "No answer came. Please try again.",
};

/** Sends what is in the box, or `said`: a quick reply that was tapped. What was being typed then stays. */
async function send(said = "") {
	if (pending || resting()) return;
	const typing = said && box.value;
	const text = said || box.value.trim();
	// A card's ID typed in the message brings the card along.
	if (!addCards(cardsTyped(text))) return;
	const { cards } = draftOf(current);
	if (!text && !cards.length) return;
	if (chatsFull(all)) {
		trouble = { chat: current, text: "Your chats are full. Delete some old ones and empty their Trash to go on." };
		return paint();
	}
	const asked = { id: uid(), who: "me", text, at: new Date().toISOString(), ...(cards.length ? { cards } : {}) };
	const from = current;
	const chat = chatNow();
	pending = { chat: from, text, cards };
	trouble = null;
	drafts.delete(from);
	if (typing) drafts.set(from, { text: typing, cards: [] });
	box.value = typing || "";
	growBox();
	paint();
	setMood("think");
	haptic("tap");
	let got;
	try {
		got = await askOrbit({ question: text, cards, chat });
		if (got.status === "ok") {
			const id = from === NEW ? uid() : from;
			const offers = await readyOffers(got.offers).catch(noted("What Orbit offered could not be made ready", { part: "AI" }, []));
			const answer = { id: uid(), who: "orbit", text: got.answer, at: new Date().toISOString(), offers, replies: got.replies };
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
		drafts.set(from, { text: [text, typed.text].filter(Boolean).join("\n"), cards: [...new Set([...cards, ...typed.cards])].slice(0, MAX_CARDS) });
		if (got.status !== "resting") trouble = { chat: from, text: TROUBLE[got.status] || TROUBLE.failed, signIn: got.status === "needs_sign_in" || got.status === "needs_age" };
		if (current === from) {
			box.value = drafts.get(from).text;
			growBox();
		}
	}
	setMood(got.status === "ok" ? "answer" : got.status === "resting" ? "rest" : "wait", got.until);
	paint();
	if (part === "list") drawList();
}

/** An answer nobody is looking at: the red dot, and a notification when the app is away and the person wants one. */
function tellAnswer(id) {
	setUnread(id);
	if (orbit.look.tell && document.visibilityState === "hidden" && permissionState() === "granted") notify("Your answer is ready.", "sy-orbit", orbitName());
}

/** Does what an offer's button says, and keeps that it is done. */
async function act(button) {
	const offer = chatNow()?.turns.flatMap((t) => t.offers || []).find((o) => o.id === button.dataset.act);
	if (!offer || offer.done || button.disabled) return;
	const chat = current;
	const mark = async (done) => {
		await keep((now) => changeOffer(now, chat, offer.id, { done }));
		if (current === chat && part === "talk") paint({ stay: true });
	};
	button.disabled = true;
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
	const offer = chatNow()?.turns.flatMap((t) => t.offers || []).find((o) => o.id === offerId);
	if (!offer) return;
	const { had, ticked, room } = listOf(offer);
	const pick = ticked.size ? [...ticked] : (offer.found || []).filter((id) => !had.has(id) && mayAsk(state.notes.find((n) => n.id === id))).slice(0, room);
	ticks.delete(offerId);
	addCards(pick);
	haptic("tap");
	paint({ stay: true });
	focusBox();
}

async function copyCode(b) {
	try {
		await navigator.clipboard.writeText(b.closest(".orbit-code").querySelector("code").textContent);
		toast("Copied");
	} catch (e) {
		report("Code from Orbit could not be copied", e, { level: "warn", part: "App" });
		toast("This browser did not let it be copied");
	}
}

// ---- The list ----

const drawList = () => paintList(panel, all, current, { trash: inTrash, unread: orbit.unread });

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
		inTrash = false;
		drawList();
		show("list");
	},
	trash: () => {
		inTrash = true;
		drawList();
		panel.querySelector('[data-do="untrash"]').focus({ preventScroll: true });
	},
	untrash: () => {
		inTrash = false;
		drawList();
		panel.querySelector(".orbit-chat__list button")?.focus({ preventScroll: true });
	},
	empty: () => askForever("Empty the Trash?", trashedChats(all).map((c) => c.id)),
	copy: copyCode,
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
	// Its own page stays; the address takes it away (leavePage).
	if (!panel || panel.hidden || inPage) return;
	closedAt = Date.now();
	if (part !== "talk") show("talk");
	panel.hidden = true;
	document.getElementById("app").inert = false;
	onToggle(false);
}

/** A tap outside makes it small again; what was typed and picked stays. */
function outside(e) {
	// A menu, a sheet or the Undo toast over the chat is not outside it.
	if (inPage || panel.hidden || panel.contains(e.target) || e.target.closest?.(".sheet, .sheet-backdrop, .toast, .pop, .msheet, .msheet-back, .orbit-fab")) return;
	close();
}

function build() {
	panel = buildChat();
	box = panel.querySelector("textarea");
	panel.addEventListener("click", (e) => {
		const b = e.target.closest("button");
		if (b?.dataset.do) return DO[b.dataset.do](b);
		if (b?.dataset.chat) return openIn(b.dataset.chat);
		if (b?.dataset.del) return remove(b.dataset.del);
		if (b?.dataset.restore) return changeList((now) => restoreChat(now, b.dataset.restore), "The chat was not restored. Please try again.");
		if (b?.dataset.forever) return askForever("Delete this chat forever?", [b.dataset.forever]);
		if (b?.dataset.reply) return send(b.dataset.reply);
		if (b?.dataset.act) return act(b);
		if (b?.dataset.add) return addFound(b.dataset.add);
		if (b?.dataset.more) {
			opened.add(b.dataset.more);
			return paint({ stay: true });
		}
		if (b?.dataset.see) {
			close();
			return openSpaceSearch(b.dataset.see);
		}
		if (b?.dataset.openCard || b?.dataset.openIndex) {
			close();
			return go(b.dataset.openCard ? `note/${b.dataset.openCard}` : `index/${b.dataset.openIndex}`);
		}
		if (b?.dataset.look) return preview(b.dataset.look);
		if (b?.dataset.off) return setPicked(draftOf(current).cards.filter((id) => id !== b.dataset.off));
		const tile = e.target.closest(".cv-wall .tile");
		if (tile && addCards([tile.dataset.card])) openIn(current);
	});
	panel.addEventListener("change", (e) => {
		const { tick, offer } = e.target.dataset;
		if (!tick) return;
		const picked = ticks.get(offer) || new Set();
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
			else close();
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
	if (panel.parentElement === host && !panel.hidden) return;
	close();
	inPage = true;
	host.append(panel);
	await openChat();
}

/** Its page was left: the next time it opens, it may be a window over the app again. */
export function leavePage() {
	if (!inPage) return;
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
	await readChats();
	if (cardId) {
		current = NEW;
		drafts.set(NEW, { text: draftOf(NEW).text, cards: [cardId] });
	} else if (orbit.unread && all.chats.some((c) => c.id === orbit.unread && !c.trashedAt)) current = orbit.unread;
	else if (pending) current = pending.chat;
	else if (current === NEW || Date.now() - closedAt > REST_MS) current = draftOf(NEW).text || draftOf(NEW).cards.length ? NEW : goingOn(all)?.id || NEW;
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
	paintMood();
	if (coarsePointer.matches && !inPage) panel.focus({ preventScroll: true });
}
