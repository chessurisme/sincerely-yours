// A card's one name for screen readers among the cards (models/card-label.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardLabel, checklistCount } from "../src/models/card-label.js";

test("card label: a checklist says how much is done", () => {
	const body = "- [x] Milk\n- [ ] Eggs\n- [X] Bread\n> - [ ] Tea";
	assert.deepEqual(checklistCount(body), { done: 2, total: 4 });
	assert.equal(cardLabel({ title: "Groceries", body }), "Groceries, a checklist, 2 of 4 done");
	assert.deepEqual(checklistCount("```md\n- [ ] not a task\n```\n- [ ] Real"), { done: 0, total: 1 }, "code is skipped");
});

test("card label: a note is named by its title, or its first line", () => {
	assert.equal(cardLabel({ title: "Morning pages", body: "Woke early.", text: "Woke early." }), "Morning pages, a note");
	assert.equal(cardLabel({ body: "x", text: "\n  Woke early today.\nMore" }), "Woke early today, a note");
	assert.equal(cardLabel({}), "A note");
	const long = cardLabel({ text: "word ".repeat(40) });
	assert.ok(long.length < 100 && long.includes("…"), "a long first line is cut at a word");
});

test("card label: pictures, a quote, and done", () => {
	assert.equal(cardLabel({ title: "Lisbon", pictures: 4 }), "Lisbon, 4 pictures");
	assert.equal(cardLabel({ pictures: 1 }), "A picture");
	assert.equal(cardLabel({ quote: true, text: "Be where your feet are." }), "Be where your feet are, a quote");
	assert.equal(cardLabel({ title: "Read this", done: true }), "Read this, a note, done");
});
