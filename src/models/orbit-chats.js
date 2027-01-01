// The chats with Orbit, as kept in the "orbitChats" setting: what is in one,
// when it is done, and how two devices' chats are put together. The fields:
// docs/wiki/data-formats.md.

import { cleanOffers } from "./orbit-offers.js";

export const CHATS_KEY = "orbitChats";
export const MAX_CARDS = 7; // in one chat
export const MAX_QUESTION = 2000; // characters
const MAX_ANSWER = 8000;
export const MAX_ABOUT = 2000; // of an answer that is replied to
const MAX_NOTES = 20;
const MAX_NOTE = 200;
const SENT_TURNS = 6; // the last messages that go along with a question; the notes hold the rest
/** A chat left this long is done: coming back later is a new subject more often than not. */
export const REST_MS = 3 * 60 * 60 * 1000;
// Under the size a synced setting may have (models/synced-settings.js): past it nothing
// would reach the person's other devices, so they are asked to delete a few first.
const FULL_CHARS = 1.2 * 1024 * 1024;
const MAX_GONE = 500;
/** A chat in the Trash goes for good after this many days, as a card does. */
export const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const time = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : "");
const ids = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && x))].slice(0, MAX_CARDS);

/** Notes as short single lines, each once. */
export const cleanNotes = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => str(x, MAX_NOTE).replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, MAX_NOTES);

/** The short answers Orbit puts on buttons when it has to ask something: up to four. */
export const cleanReplies = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => str(x, 40).replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 4);

function cleanTurn(t) {
	if (!t || typeof t !== "object" || typeof t.id !== "string" || !time(t.at)) return null;
	const who = t.who === "orbit" ? "orbit" : "me";
	const text = str(t.text, who === "me" ? MAX_QUESTION : MAX_ANSWER);
	const cards = who === "me" ? ids(t.cards) : [];
	const offers = who === "orbit" ? cleanOffers(t.offers) : [];
	const replies = who === "orbit" ? cleanReplies(t.replies) : [];
	const about = who === "me" ? str(t.about, MAX_ABOUT) : "";
	return text || cards.length ? { id: t.id, who, text, at: t.at, ...(about ? { about } : {}), ...(who === "orbit" && time(t.hearted) ? { hearted: t.hearted } : {}), ...(cards.length ? { cards } : {}), ...(offers.length ? { offers } : {}), ...(replies.length ? { replies } : {}), ...(who === "orbit" && (t.alone === "yes" || t.alone === "talk") ? { alone: t.alone } : {}), ...(who === "orbit" && typeof t.kept === "string" && t.kept ? { kept: t.kept } : {}) } : null;
}

/** Until Jan 2027 a question and its answer with the same time could be kept the wrong way round: such a pair is turned back. */
function pairsRight(turns) {
	const same = (a, b, who) => b?.who === who && b.at === a.at;
	for (let i = 0; i < turns.length - 1; i++) if (turns[i].who === "orbit" && same(turns[i], turns[i + 1], "me") && !same(turns[i], turns[i - 1], "me")) [turns[i], turns[i + 1]] = [turns[i + 1], turns[i]];
	return turns;
}

function cleanChat(c) {
	if (!c || typeof c !== "object" || typeof c.id !== "string" || !c.id) return null;
	const turns = pairsRight((Array.isArray(c.turns) ? c.turns : []).map(cleanTurn).filter(Boolean));
	if (!turns.length) return null;
	const talkedAt = turns.at(-1).at;
	return { id: c.id, changedAt: time(c.changedAt) || talkedAt, title: str(c.title, 120), notes: cleanNotes(c.notes), turns, ...(time(c.trashedAt) ? { trashedAt: c.trashedAt } : {}) };
}

/** The setting as it should be, whatever was stored: { chats (newest first), gone: { id: when } }. */
export function cleanChats(raw) {
	const r = raw && typeof raw === "object" ? raw : {};
	const gone = Object.fromEntries(Object.entries(r.gone && typeof r.gone === "object" ? r.gone : {}).filter(([, at]) => time(at)));
	return settle((Array.isArray(r.chats) ? r.chats : []).map(cleanChat).filter(Boolean), gone);
}

export const talkedAt = (chat) => chat.turns.at(-1).at;

/** Newest first, without the deleted ones, and with only the newest delete marks. */
function settle(chats, gone) {
	return {
		chats: chats.filter((c) => !(gone[c.id] >= c.changedAt)).sort((a, b) => (talkedAt(a) < talkedAt(b) ? 1 : -1)),
		gone: Object.fromEntries(Object.entries(gone).sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : a[0] < b[0] ? 1 : -1)).slice(0, MAX_GONE)),
	};
}

/**
 * Two devices' chats as one: every chat of both, with every message of both. A chat
 * deleted on one stays deleted, unless it was written in (or brought back) after that.
 */
export function mergeChats(a, b) {
	const [mine, other] = [cleanChats(a), cleanChats(b)];
	const gone = { ...mine.gone };
	for (const [id, at] of Object.entries(other.gone)) if (!(gone[id] >= at)) gone[id] = at;
	const byId = new Map(mine.chats.map((c) => [c.id, c]));
	for (const c of other.chats) {
		const here = byId.get(c.id);
		byId.set(c.id, here ? mergeChat(here, c) : c);
	}
	return settle([...byId.values()], gone);
}

function mergeChat(a, b) {
	// The same answer whichever device asks, or the two would trade copies for ever.
	const [older, newer] = a.changedAt < b.changedAt || (a.changedAt === b.changedAt && JSON.stringify(a) < JSON.stringify(b)) ? [a, b] : [b, a];
	const turns = new Map([...older.turns, ...newer.turns].map((t) => [t.id, t]));
	// Two with the same time keep the order they were kept in: an answer found on the device comes in the same moment as its question.
	return { ...newer, turns: [...turns.values()].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)) };
}

/** The chat still going on: the newest, while it was talked in within REST_MS. Every other one is done. */
export function openChat({ chats }, now = Date.now()) {
	const chat = chats.find((c) => !c.trashedAt);
	return chat && now - Date.parse(talkedAt(chat)) < REST_MS ? chat : null;
}

/** What a chat is called in the list: the start of its first question. */
export function chatTitle(text) {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > 48 ? `${line.slice(0, 47).trim()}…` : line || "About a card";
}

/**
 * The chats with a question and its answer added to the chat `id` (a new chat when there
 * is none). Both at once: a question that got no answer stays in the box, not in the chat.
 */
export function addTurns(all, id, turns, notes) {
	const old = all.chats.find((c) => c.id === id);
	const chat = {
		id,
		changedAt: turns.at(-1).at,
		title: old?.title || chatTitle(turns[0].text),
		notes: notes ? cleanNotes(notes) : old?.notes || [],
		turns: [...(old?.turns || []), ...turns],
	};
	return cleanChats({ chats: [chat, ...all.chats.filter((c) => c.id !== id)], gone: all.gone });
}

/** The chats to show, and the ones in the Trash (the last put there first). */
export const keptChats = ({ chats }) => chats.filter((c) => !c.trashedAt);
export const trashedChats = ({ chats }) => chats.filter((c) => c.trashedAt).sort((a, b) => (a.trashedAt < b.trashedAt ? 1 : -1));
/** Days until a chat in the Trash goes for good. */
export const daysLeft = (chat, now = Date.now()) => Math.max(0, Math.ceil(TRASH_DAYS - (now - Date.parse(chat.trashedAt)) / DAY_MS));

const changeChat = (all, id, fn) => settle(all.chats.map((c) => (c.id === id ? fn(c) : c)), all.gone);

/** The chats with `id` in the Trash. */
export const trashChat = (all, id, at = new Date().toISOString()) => changeChat(all, id, (c) => ({ ...c, trashedAt: at, changedAt: at }));
/** The chats with `id` out of the Trash again. */
export const restoreChat = (all, id, at = new Date().toISOString()) => changeChat(all, id, ({ trashedAt: _was, ...c }) => ({ ...c, changedAt: at }));
/** The chats without those past their days in the Trash; the same object when there are none. */
export function emptyOldChats(all, now = Date.now()) {
	return trashedChats(all).filter((c) => now - Date.parse(c.trashedAt) > TRASH_DAYS * DAY_MS).reduce((left, c) => deleteChat(left, c.id), all);
}

/** The chats with one of Orbit's offers changed (taken, or taken back). */
export const changeOffer = (all, chatId, offerId, change, at = new Date().toISOString()) =>
	changeChat(all, chatId, (c) => ({ ...c, changedAt: at, turns: c.turns.map((t) => (t.offers?.some((o) => o.id === offerId) ? { ...t, offers: t.offers.map((o) => (o.id === offerId ? { ...o, ...change } : o)) } : t)) }));

const changeTurn = (all, chatId, turnId, change, at) => changeChat(all, chatId, (c) => ({ ...c, changedAt: at, turns: c.turns.map((t) => (t.id === turnId ? { ...t, ...change } : t)) }));
/** The chats with an answer marked as kept in the note `noteId`. */
export const markKept = (all, chatId, turnId, noteId, at = new Date().toISOString()) => changeTurn(all, chatId, turnId, { kept: noteId }, at);
/** The chats with a heart on an answer, or with it taken off. */
export const heartTurn = (all, chatId, turnId, on, at = new Date().toISOString()) => changeTurn(all, chatId, turnId, { hearted: on ? at : "" }, at);
/** Every answer with a heart, the last one given first: [{ chat, turn }]. */
export const heartedTurns = (all) => keptChats(all).flatMap((chat) => chat.turns.filter((t) => t.hearted).map((turn) => ({ chat, turn }))).sort((a, b) => (a.turn.hearted < b.turn.hearted ? 1 : -1));

/** All an answer says, its boxes too. `nameOf(id)` gives what stands for a card it found, or "" to leave it out. */
export function wholeAnswer(turn, nameOf) {
	const boxes = (turn.offers || []).map((o) => [o.do === "create" || o.do === "rename" ? o.title : "", o.text, (o.found || []).map(nameOf).filter(Boolean).map((n) => `- ${n}`).join("\n")].filter(Boolean).join("\n"));
	return [turn.text, ...boxes].filter(Boolean).join("\n\n");
}

/**
 * An answer as a note: { title, body }. Its title is the question, or the chat's name when
 * the question was only a word or two ("Yes"). `links` are the short IDs of the cards it read, `nameOf` as for wholeAnswer.
 */
export function answerNote(chat, turnId, links, nameOf = () => "") {
	const i = chat.turns.findIndex((t) => t.id === turnId);
	const asked = chat.turns.slice(0, i).findLast((t) => t.who === "me")?.text.replace(/\s+/g, " ").trim() || "";
	return { title: asked.length > 12 ? asked.slice(0, 200) : chat.title, body: [wholeAnswer(chat.turns[i], nameOf), links.length && `Cards used: ${links.map((id) => `[[${id}]]`).join(", ")}`].filter(Boolean).join("\n\n") };
}

/** The chats without `id` for good, with a mark so another device drops it too. */
export function deleteChat(all, id, at = new Date().toISOString()) {
	return settle(all.chats.filter((c) => c.id !== id), { ...all.gone, [id]: at });
}

/** Every card the chat is about, each once. */
export const chatCards = (chat) => [...new Set((chat?.turns || []).flatMap((t) => t.cards || []))];

/** The messages that go along with the next question. */
export const sentTurns = (chat) => (chat?.turns || []).slice(-SENT_TURNS).map(({ who, text }) => ({ who, text }));

export const chatsFull = (all) => JSON.stringify(all).length > FULL_CHARS;
