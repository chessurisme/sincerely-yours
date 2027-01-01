// Orbit: how it looks, and its chats (kept, done, deleted, and put together
// from two devices). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, cleanOrbit, extraColorOf, orbitFace } from "../src/models/orbit.js";
import { addTurns, chatCards, chatTitle, cleanChats, deleteChat, mergeChats, openChat, REST_MS, restoreChat, trashChat, emptyOldChats, keptChats, changeOffer, sentTurns } from "../src/models/orbit-chats.js";
import { compareSyncedSettings, loadSyncedSettings } from "../src/models/synced-settings.js";

const at = (min) => new Date(Date.UTC(2027, 0, 1, 10, min)).toISOString();
const pair = (n, min, cards) => [{ id: `q${n}`, who: "me", text: `Question ${n}`, at: at(min), ...(cards ? { cards } : {}) }, { id: `a${n}`, who: "orbit", text: `Answer ${n}`, at: at(min + 1) }];
const empty = cleanChats(null);

test("Orbit's look is always one the app has, and each extra keeps its own color", () => {
	assert.deepEqual(cleanOrbit({ look: "nope", color: 4, extra: "hat", extraColors: { bow: "pink", hat: "red", phones: "<b>" } }), { on: false, name: "Orbit", bubble: true, tell: false, look: "glass", color: "teal", extra: "none", extraColors: { bow: "pink" } });
	const bow = cleanOrbit({ extra: "bow", extraColors: { bow: "pink" } });
	assert.equal(extraColorOf(bow), "pink");
	assert.equal(extraColorOf({ ...bow, extra: "nerd" }), "black");
	assert.equal(extraColorOf({ ...bow, extra: "none" }), "");
	assert.match(orbitFace(bow).extraColor, /^#/);
});

test("a question and its answer start a chat, named by the question", () => {
	const all = addTurns(empty, "c1", pair(1, 0, ["n1"]), ["Likes  tea"]);
	assert.equal(all.chats[0].title, "Question 1");
	assert.deepEqual(all.chats[0].notes, ["Likes tea"]);
	const more = addTurns(all, "c1", pair(2, 5, ["n1", "n2"]));
	assert.deepEqual(chatCards(more.chats[0]), ["n1", "n2"]);
	assert.deepEqual(more.chats[0].notes, ["Likes tea"]);
	assert.equal(chatTitle("x".repeat(90)).length, 48);
	assert.equal(sentTurns(addTurns(addTurns(more, "c1", pair(3, 8)), "c1", pair(4, 11)).chats[0]).length, 6);
});

test("only the newest chat is going on, and not after three hours", () => {
	const all = addTurns(addTurns(empty, "c1", pair(1, 0)), "c2", pair(2, 10));
	const last = Date.parse(at(11));
	assert.equal(openChat(all, last + 1000).id, "c2");
	assert.equal(openChat(all, last + REST_MS), null);
	assert.equal(openChat(empty), null);
});

test("chats made on two devices are both kept, and so is every message", () => {
	const shared = addTurns(empty, "c1", pair(1, 0));
	const phone = addTurns(addTurns(shared, "c1", pair(2, 5)), "c2", pair(3, 20));
	const laptop = addTurns(addTurns(shared, "c1", pair(4, 9)), "c3", pair(5, 30));
	const both = mergeChats(phone, laptop);
	assert.deepEqual(both.chats.map((c) => c.id), ["c3", "c2", "c1"]);
	assert.deepEqual(both.chats[2].turns.map((t) => t.id), ["q1", "a1", "q2", "a2", "q4", "a4"]);
	// The same answer from either side, so two devices stop trading.
	assert.deepEqual(mergeChats(laptop, phone), both);
	assert.deepEqual(mergeChats(both, phone), both);
});

test("a deleted chat stays deleted on every device, unless it is brought back", () => {
	const all = addTurns(addTurns(empty, "c1", pair(1, 0)), "c2", pair(2, 10));
	const less = deleteChat(all, "c1", at(20));
	assert.deepEqual(mergeChats(all, less).chats.map((c) => c.id), ["c2"]);
});

test("broken chats are left out", () => {
	assert.deepEqual(cleanChats({ chats: [null, { id: "x" }, { id: "y", turns: [{ id: "t", at: "soon", text: "hi" }] }], gone: { a: 5 } }), empty);
});

test("a sync puts chats together instead of letting the newer copy win", () => {
	const mine = addTurns(empty, "c1", pair(1, 0));
	const drive = addTurns(empty, "c2", pair(2, 10));
	loadSyncedSettings(new Map([["orbitChats", mine], ["settingsStamps", { orbitChats: at(1) }]]));
	const { take, stale } = compareSyncedSettings({ orbitChats: { value: drive, at: at(11) } });
	assert.deepEqual(take, [["orbitChats", mergeChats(mine, drive), at(11)]]);
	assert.equal(stale, true);
	loadSyncedSettings(new Map([["orbitChats", take[0][1]], ["settingsStamps", { orbitChats: at(11) }]]));
	assert.deepEqual(compareSyncedSettings({ orbitChats: { value: take[0][1], at: at(11) } }), { take: [], stale: false });
});

// ── What goes to the AI ────
import { cardForOrbit, cardsTyped, mayAsk, picturesForOrbit } from "../src/models/orbit-words.js";
import { state } from "../src/models/state.js";

const note = (id, more) => ({ id, title: "", body: "", createdAt: at(0), updatedAt: at(0), tags: [], ...more });

test("a card's words keep its ticks, and lose its pasted pictures", () => {
	const words = cardForOrbit(note("aaaa1111-1", { title: "Trip", body: "- [x] Jacket\n- [ ] Bus\n\n![](data:image/png;base64,AAAA)", tags: ["baguio"] }));
	assert.equal(words.title, "Trip");
	assert.match(words.text, /- \[x\] Jacket\n- \[ \] Bus/);
	assert.match(words.text, /Tags: baguio/);
	assert.doesNotMatch(words.text, /base64/);
	const link = cardForOrbit(note("bbbb2222-2", { article: { type: "book", kind: "web", title: "Piranesi", book: { authors: ["Susanna Clarke"] }, facts: ["Pages: 272"], summary: "A house with no end." } }));
	assert.match(link.text, /By: Susanna Clarke\nPages: 272\nSummary: A house with no end\./);
});

test("private and blocked cards never go, not even by their ID", () => {
	const open = note("aaaa1111-1"), secret = note("bbbb2222-2", { tags: ["private"] }), locked = note("cccc3333-3", { aiLocked: true });
	state.notes = [open, secret, locked];
	assert.deepEqual([open, secret, locked, undefined].map(mayAsk), [true, false, false, false]);
	assert.deepEqual(cardsTyped("Compare #aaaa1111 with [[bbbb2222]], cccc3333 and aaaa1111 or whatever"), [open.id]);
	state.notes = [];
});

test("six pictures at most, each card's first before anyone's second", () => {
	const pics = (...names) => note(names.join(), { body: names.map((n) => `![](https://x.test/${n}.png)`).join("\n") });
	assert.deepEqual(picturesForOrbit([pics("a1", "a2", "a3", "a4", "a5", "a6", "a7"), pics("b1", "b2")]).slice(0, 6).map((p) => p.src.slice(15, 17) + p.card), ["a10", "b11", "a20", "b21", "a30", "a40"]);
	// An article's text says where each one sits.
	const text = cardForOrbit(pics("a1", "a2"), new Map([["https://x.test/a1.png", "1"]])).text;
	assert.match(text, /\[Picture 1\]\n\[A picture you were not given\]/);
	assert.match(cardForOrbit(note("c", { body: '![A cup](https://x.test/c.png "Tea")' }), new Map([["https://x.test/c.png", "2 to 3"]])).text, /\[Picture 2 to 3: A cup\]/);
});

test("a chat waits in the Trash for thirty days: another device sees it there, and it can come back", () => {
	let all = addTurns(cleanChats(null), "c1", pair(1, 0));
	all = addTurns(all, "c2", pair(2, 10));
	const less = trashChat(all, "c2", at(20));
	assert.deepEqual(keptChats(less).map((c) => c.id), ["c1"]);
	assert.equal(openChat(less, Date.parse(at(21))).id, "c1");
	assert.equal(mergeChats(all, less).chats.find((c) => c.id === "c2").trashedAt, at(20));
	assert.deepEqual(keptChats(mergeChats(less, restoreChat(less, "c2", at(30)))).map((c) => c.id), ["c2", "c1"]);
	assert.equal(emptyOldChats(less, Date.parse(at(20)) + 29 * 864e5), less);
	const later = emptyOldChats(less, Date.parse(at(20)) + 31 * 864e5);
	assert.deepEqual(later.chats.map((c) => c.id), ["c1"]);
	assert.ok(later.gone.c2);
});

test("an offer taken stays taken, here and on another device", () => {
	const turns = pair(1, 0);
	turns[1].offers = [{ id: "o1", do: "create", title: "Tea" }, { id: "o2", do: "launch" }];
	turns[1].replies = ["Yes", "Yes", "No"];
	const all = addTurns(cleanChats(null), "c1", turns);
	assert.deepEqual(all.chats[0].turns[1].offers, [{ id: "o1", do: "create", title: "Tea" }]);
	assert.deepEqual(all.chats[0].turns[1].replies, ["Yes", "No"]);
	const done = changeOffer(all, "c1", "o1", { done: "note-1" }, at(5));
	assert.equal(mergeChats(all, done).chats[0].turns[1].offers[0].done, "note-1");
	assert.equal(changeOffer(done, "c1", "o1", { done: "" }).chats[0].turns[1].offers[0].done, "");
});

test("a name is one short line", () => {
	assert.equal(cleanName("  Luna \n <b> "), "Luna b");
	assert.equal(cleanName("x".repeat(50)).length, 20);
	assert.equal(cleanName("   "), "Orbit");
});

// ── Homes for lost cards, and answers kept ────
import { homesFor, looseCards } from "../src/models/orbit-homes.js";
import { answerNote, markKept } from "../src/models/orbit-chats.js";

const list = (id, cards, more) => ({ id, name: id, entries: cards.map((c) => ({ kind: "note", id: c })), ...more });

test("a lost card's home comes from its tags or its closest cards, never from a hidden one", () => {
	const notes = [note("a", { tags: ["tea"] }), note("b", { tags: ["Tea"] }), note("c", { tags: ["trip"] }), note("d", { tags: ["trip", "private"] }), note("e", { tags: ["trip", "private"] }), note("x", { tags: ["tea"] }), note("y"), note("z", { tags: ["trip"] })];
	const indexes = [list("Tea", ["a", "b"]), list("Trips", ["c", "d", "e"])];
	const at = (id) => notes.find((n) => n.id === id);
	const near = (n) => (n.id === "y" ? [{ note: at("a"), s: 60 }, { note: at("b"), s: 50 }] : []);
	assert.deepEqual(homesFor([at("x"), at("y"), at("z")], { notes, indexes, near }), { x: "Tea", y: "Tea" });
	assert.deepEqual(homesFor([at("z")], { notes, indexes: [list("Trips", [], { about: { tag: "trip" } })], near }), { z: "Trips" });
});

test("lost cards are the ones in no Index that Orbit may see", () => {
	state.notes = [note("a"), note("b"), note("c", { tags: ["private"] }), note("d", { aiLocked: true }), note("e", { parentId: "b" })];
	state.indexes = [list("Tea", ["a"])];
	assert.deepEqual(looseCards().map((n) => n.id), ["b"]);
	state.notes = [];
	state.indexes = [];
});

test("an answer kept as a note is named by its question and links its cards", () => {
	const turns = pair(1, 0, ["n1"]);
	turns[0].text = "What is left for the trip?";
	let all = addTurns(cleanChats(null), "c1", turns);
	assert.deepEqual(answerNote(all.chats[0], "a1", ["aaaa1111"]), { title: "What is left for the trip?", body: "Answer 1\n\nCards used: [[aaaa1111]]" });
	const yes = pair(2, 5);
	yes[0].text = "Yes";
	all = addTurns(all, "c1", yes);
	assert.deepEqual(answerNote(all.chats[0], "a2", []), { title: "What is left for the trip?", body: "Answer 2" });
	all = markKept(all, "c1", "a2", "note-9", at(20));
	assert.equal(cleanChats(all).chats[0].turns[3].kept, "note-9");
});

import { heartedTurns, heartTurn, wholeAnswer } from "../src/models/orbit-chats.js";

test("hearts are listed newest first, and not for a chat in the Trash", () => {
	let all = addTurns(addTurns(cleanChats(null), "c1", pair(1, 0)), "c2", pair(2, 10));
	all = heartTurn(heartTurn(all, "c2", "a2", true, at(20)), "c1", "a1", true, at(30));
	assert.deepEqual(heartedTurns(cleanChats(all)).map((h) => h.turn.id), ["a1", "a2"]);
	assert.deepEqual(heartedTurns(trashChat(all, "c1", at(40))).map((h) => h.turn.id), ["a2"]);
	assert.deepEqual(heartedTurns(heartTurn(all, "c1", "a1", false, at(40))).map((h) => h.turn.id), ["a2"]);
});

test("a copied answer has its boxes too, without a card that is private now", () => {
	const turn = { text: "Here.", offers: [{ do: "create", title: "Tea", text: "Two minutes" }, { do: "find", words: "tea", found: ["a", "b"] }] };
	assert.equal(wholeAnswer(turn, (id) => (id === "a" ? "Green tea" : "")), "Here.\n\nTea\nTwo minutes\n\n- Green tea");
});

test("an answer stays under its question when both have the same time", () => {
	const same = [{ id: "z", who: "me", text: "Find lost cards", at: at(1) }, { id: "a", who: "orbit", text: "These cards sit in no Index.", at: at(1) }];
	const all = addTurns(cleanChats(null), "c1", same);
	const order = (x) => x.chats[0].turns.map((t) => t.who);
	assert.deepEqual(order(mergeChats(all, all)), ["me", "orbit"]);
	// One kept the wrong way round before is put right as it is read.
	assert.deepEqual(order(cleanChats({ chats: [{ ...all.chats[0], turns: [...same].reverse() }], gone: {} })), ["me", "orbit"]);
});

import { weekDue, weekOf, weekStarts } from "../src/models/orbit-week.js";

test("the weekly look back counts seven days, and pairs a new card with the closest older one", () => {
	const now = new Date(2027, 0, 20, 12);
	const ago = (id, days, more) => note(id, { createdAt: new Date(2027, 0, 20 - days, 9).toISOString(), ...more });
	const [a, b, edge, out, old, older, secret] = [ago("a", 0, { tags: ["tea"] }), ago("b", 2, { tags: ["Tea", "private"] }), ago("edge", 7, { tags: ["tea"] }), ago("out", 8), ago("old", 40), ago("older", 400), ago("secret", 90, { tags: ["private"] })];
	const near = (n) => (n === a ? [{ note: secret, e: { s: 90 } }, { note: edge, e: { s: 80 } }, { note: old, e: { s: 40 } }, { note: older, e: { s: 60 } }] : []);
	const week = weekOf([old, edge, a, b, out, older, secret], near, now);
	assert.deepEqual(week.cards.map((n) => n.id), ["a", "edge"]);
	assert.deepEqual(week.tag, { name: "tea", count: 2 });
	assert.deepEqual([week.pair.card.id, week.pair.older.id], ["a", "older"]);
	assert.equal(weekOf([old], near, now), null);
});

test("the look back stays a day, or until it is skipped, then waits for a week", () => {
	const t = Date.parse(at(0)), hour = 36e5, kept = { at: at(0) };
	assert.deepEqual([null, kept].map((k) => weekDue(k, t + hour)), [true, true]);
	assert.equal(weekDue({ ...kept, skipped: true }, t + hour), false);
	assert.equal(weekDue(kept, t + 25 * hour), false);
	assert.equal(weekDue({ ...kept, skipped: true }, t + 7 * 24 * hour), true);
	assert.deepEqual([weekStarts(null, t), weekStarts(kept, t + hour), weekStarts(kept, t + 7 * 24 * hour)], [true, false, true]);
});
