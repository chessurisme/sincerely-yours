// The chats with Orbit, as kept in the "orbitChats" setting: what is in one,
// when it is done, and how two devices' chats are put together. The fields:
// docs/wiki/data-formats.md.

export const CHATS_KEY = "orbitChats";
export const MAX_CARDS = 7; // in one chat
export const MAX_QUESTION = 2000; // characters
const MAX_ANSWER = 8000;
const MAX_NOTES = 20;
const MAX_NOTE = 200;
const SENT_TURNS = 6; // the last messages that go along with a question; the notes hold the rest
/** A chat left this long is done: coming back later is a new subject more often than not. */
export const REST_MS = 3 * 60 * 60 * 1000;
// Under the size a synced setting may have (models/synced-settings.js): past it nothing
// would reach the person's other devices, so they are asked to delete a few first.
const FULL_CHARS = 1.2 * 1024 * 1024;
const MAX_GONE = 500;

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const time = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : "");
const ids = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && x))].slice(0, MAX_CARDS);

/** Notes as short single lines, each once. */
export const cleanNotes = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => str(x, MAX_NOTE).replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, MAX_NOTES);

function cleanTurn(t) {
	if (!t || typeof t !== "object" || typeof t.id !== "string" || !time(t.at)) return null;
	const who = t.who === "orbit" ? "orbit" : "me";
	const text = str(t.text, who === "me" ? MAX_QUESTION : MAX_ANSWER);
	const cards = who === "me" ? ids(t.cards) : [];
	return text || cards.length ? { id: t.id, who, text, at: t.at, ...(cards.length ? { cards } : {}) } : null;
}

function cleanChat(c) {
	if (!c || typeof c !== "object" || typeof c.id !== "string" || !c.id) return null;
	const turns = (Array.isArray(c.turns) ? c.turns : []).map(cleanTurn).filter(Boolean);
	if (!turns.length) return null;
	const talkedAt = turns.at(-1).at;
	return { id: c.id, changedAt: time(c.changedAt) || talkedAt, title: str(c.title, 120), notes: cleanNotes(c.notes), turns };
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
	return { ...newer, turns: [...turns.values()].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.id < y.id ? -1 : 1)) };
}

/** The chat still going on: the newest, while it was talked in within REST_MS. Every other one is done. */
export function openChat({ chats }, now = Date.now()) {
	const chat = chats[0];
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

/** The chats without `id`, with a mark so another device drops it too. */
export function deleteChat(all, id, at = new Date().toISOString()) {
	return settle(all.chats.filter((c) => c.id !== id), { ...all.gone, [id]: at });
}

/** A deleted chat, back where it was: changed after the delete, so its mark no longer counts. */
export function bringBackChat(all, chat, at = new Date().toISOString()) {
	const stamp = all.gone[chat.id] >= at ? new Date(Date.parse(all.gone[chat.id]) + 1).toISOString() : at;
	return settle([...all.chats.filter((c) => c.id !== chat.id), { ...chat, changedAt: stamp }], all.gone);
}

/** Every card the chat is about, each once. */
export const chatCards = (chat) => [...new Set((chat?.turns || []).flatMap((t) => t.cards || []))];

/** The messages that go along with the next question. */
export const sentTurns = (chat) => (chat?.turns || []).slice(-SENT_TURNS).map(({ who, text }) => ({ who, text }));

export const chatsFull = (all) => JSON.stringify(all).length > FULL_CHARS;
