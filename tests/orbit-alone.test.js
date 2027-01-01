// What Orbit answers by itself, with no AI asked (models/orbit-ask.js, models/orbit-alone.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerAlone } from "../src/models/orbit-alone.js";
import { dayAhead, readAsk } from "../src/models/orbit-ask.js";
import { addTurns, cleanChats, sentTurns } from "../src/models/orbit-chats.js";
import { state } from "../src/models/state.js";

const now = new Date(2027, 0, 1, 12); // a Friday
const ask = (text, more) => readAsk(text, { now, indexes: ["Travel", "Tea shelf"], ...more });
const one = { picked: ["a"], inChat: ["a"] };
const two = { picked: ["a", "b"], inChat: ["a", "b"] };
const searches = (text, more) => ask(text, more)?.searches;

test("plain asks to find cards become searches", () => {
	for (const [text, want] of [
		["Find my tea cards", ["tea"]],
		["hey Orbit, can you please find me all the cards about tea?", ["tea"]],
		["find tea", ["tea"]],
		["search for bay leaf", ["bay leaf"]],
		["Show me notes tagged Rainy Days", ["#Rainy-Days"]],
		["do I have any cards about Baguio?", ["Baguio"]],
		["Where is my passport note", ["passport"]],
		["find my adobo recipes", ["type:recipe adobo", "recipe adobo"]],
		["show me my recipes", ["type:recipe"]],
		["show videos about tea from last week", ["on:last-week type:video tea", "on:last-week video tea"]],
		["what did I save yesterday?", ["on:yesterday"]],
		["show my pinned cards", ["is:pinned"]],
		['find "salt and pepper"', ['"salt and pepper"']],
	]) assert.deepEqual(searches(text), want, text);
	assert.deepEqual(ask("How many recipes do I have?"), { do: "count", searches: ["type:recipe"], label: "recipes" });
	assert.deepEqual(ask("how many cards do I have"), { do: "count" });
	assert.deepEqual(ask("Put my tea cards together"), { do: "gather", title: "Tea", searches: ["tea"], label: "tea" });
	assert.equal(ask("put my tea cards together in an index called Cozy cups").title, "Cozy cups");
	assert.deepEqual(ask("find lost cards"), { do: "lost" });
});

test("anything that takes thinking is left to the AI", () => {
	for (const text of ["Find a good recipe for adobo", "find my tea cards and compare them", "Which ones have bay leaf?", "find the best tea", "show me how to cook rice", "What should I cook tonight?", "find cards that make me happy", "make an index for me", "look up the weather", "Plan it", "how many days until Christmas", "open the door", "yes", "remind me to buy milk tomorrow", ""]) assert.equal(ask(text), null, text);
	// With a card in the chat these are about the card, not a search.
	for (const text of ["find the price", "where is my seat", "rename this to something shorter", "tag this with the right tags", "add this to the chat", "summarize this in three words", "show me this in French", "translate this", "what does this say about rice", "delete the second line"]) assert.equal(ask(text, one), null, text);
});

test("changes are for the card picked, and only when it is clear which", () => {
	assert.deepEqual(ask("Pin this", one), { do: "pin", cards: ["a"] });
	assert.deepEqual(ask("delete these cards", two), { do: "delete", cards: ["a", "b"] });
	assert.deepEqual(ask("rename it to “Good Lunch”", one), { do: "rename", title: "Good Lunch", cards: ["a"] });
	assert.deepEqual(ask("tag this as #tea, rainy days and home", one), { do: "tag", tags: ["tea", "rainy days", "home"], cards: ["a"] });
	assert.deepEqual(ask("add this to travel", one), { do: "index", title: "Travel", cards: ["a"] });
	assert.deepEqual(ask("put this in the Cooking index", one), { do: "index", title: "Cooking", cards: ["a"] });
	assert.deepEqual(ask("Show me this in three days aaaa1111", { ...one, ids: ["aaaa1111"] }), { do: "back", day: "2027-01-04", cards: ["a"] });
	assert.deepEqual(ask("delete aaaa1111 and #bbbb2222", { ...two, ids: ["aaaa1111", "bbbb2222"] }), { do: "delete", cards: ["a", "b"] });
	assert.deepEqual(ask("find cards like this", one), { do: "near", cards: ["a"] });
	assert.deepEqual(ask("New note: Buy milk\n- [ ] Oat"), { do: "create", title: "Buy milk", text: "- [ ] Oat" });
	assert.equal(ask("pin this"), null);
	assert.equal(ask("pin this", two), null);
	assert.equal(ask("delete this", { inChat: ["a", "b"] }), null);
});

test("a day is always one to come", () => {
	for (const [said, want] of [["tomorrow", "2027-01-02"], ["on Friday", "2027-01-08"], ["next Monday", "2027-01-04"], ["in 2 weeks", "2027-01-15"], ["in a month", "2027-02-01"], ["Jan 5th", "2027-01-05"], ["Dec 25", "2027-12-25"], ["today", ""], ["yesterday", ""], ["in French", ""], ["2026-12-01", ""]]) assert.equal(dayAhead(said, now), want, said);
});

const card = (id, more) => ({ id, title: "", body: "", createdAt: "2026-12-20T08:00:00.000Z", updatedAt: "", dayKey: "2026-12-20", tags: [], ...more });
const answer = (text, more) => answerAlone({ text, now, uid: () => "o", ...more });

test("it answers from the cards it may see, and leaves the AI what it can't find", () => {
	state.notes = [
		card("aaaa1111-1", { title: "Trip to Baguio", body: "- [ ] Book the bus\n- [x] Pack", summary: "Two things to do before the bus." }),
		card("bbbb2222-2", { title: "Green tea" }),
		card("cccc3333-3", { title: "Secret tea", tags: ["private"] }),
		card("dddd4444-4", { title: "Blocked tea", aiLocked: true }),
	];
	const tea = answer("find my tea cards");
	assert.deepEqual([tea.sure, tea.alone, tea.offers], [true, "yes", [{ id: "o", do: "find", words: "tea", found: ["bbbb2222-2"] }]]);
	assert.equal(answer("find my coffee cards").sure, false);
	assert.match(answer("how many cards do I have").answer, /^You have 2 cards\./);
	const cards = ["aaaa1111-1"];
	assert.equal(answer("summarize this", { cards }).answer, "Two things to do before the bus.");
	assert.equal(answer("What is left?", { cards }).answer, "1 of 2 left in *Trip to Baguio*:\n- Book the bus");
	assert.equal(answer("summarize this", { cards: ["bbbb2222-2"] }), null);
	assert.equal(answer("summarize this", { cards: ["cccc3333-3"] }), null);
	assert.equal(answer("tag this private", { cards }), null);
	assert.equal(answer("Hi Luna", { name: "Luna" }).alone, "talk");
	state.notes = [];
});

test("what comes after a question of the AI's is its to read; a mark says who answered", () => {
	const at = "2027-01-01T10:00:00.000Z";
	const chat = (more) => addTurns(cleanChats(null), "c", [{ id: "q", who: "me", text: "Hm", at }, { id: "a", who: "orbit", text: "Which one?", at, ...more }]).chats[0];
	assert.equal(answer("find tea", { chat: chat() }), null);
	assert.equal(answer("thanks", { chat: chat({ alone: "yes" }) }).answer, "You're welcome.");
	assert.equal(chat({ alone: "no" }).turns[1].alone, undefined);
	assert.deepEqual(sentTurns(chat({ alone: "yes" }))[1], { who: "orbit", text: "Which one?" });
});

test("the best match comes first, not the newest card", () => {
	const made = (i) => `2026-12-${10 + i}T08:00:00.000Z`;
	const card = (id, i, more) => ({ id, title: "", body: "", tags: [], createdAt: made(i), dayKey: made(i).slice(0, 10), ...more });
	state.notes = [
		card("part", 9, { title: "January", body: "The billsboard downtown" }),
		card("text", 8, { title: "Reimbursements", body: "Paid the bills." }),
		card("tag", 7, { title: "December", tags: ["Bills"] }),
		card("inside", 6, { title: "All my bills for June" }),
		card("line", 1, { body: "Bills\nRent, water" }),
		card("title", 0, { title: "Bills" }),
	];
	const got = answerAlone({ text: "Find Bills card", now, uid: () => "o1" });
	assert.deepEqual(got.offers[0].found, ["title", "inside", "line", "tag", "text", "part"]);
	state.notes = [];
});
