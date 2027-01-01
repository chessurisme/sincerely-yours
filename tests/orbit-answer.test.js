// Orbit's answers read into pieces, and what it offers to do (models/orbit-answer.js,
// models/orbit-offers.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerBlocks, spans } from "../src/models/orbit-answer.js";
import { arriveTimes } from "../src/models/orbit-pace.js";
import { cleanOffers, findCards, offersFrom } from "../src/models/orbit-offers.js";

test("an answer becomes paragraphs, lists, code, callouts and quotes", () => {
	const blocks = answerBlocks("Hello.\n\n- one\n- two\n\n3. three\n4. four\n```js\nlet a = 1;\n\n- not a list\n```\n> [!warning] Hot pan\n\n> [!tip] Salt\n> A pinch first\n\n> said so");
	assert.deepEqual(blocks, [
		{ kind: "p", text: "Hello." },
		{ kind: "ul", items: ["one", "two"] },
		{ kind: "ol", start: 3, items: ["three", "four"] },
		{ kind: "code", lang: "js", text: "let a = 1;\n\n- not a list" },
		{ kind: "callout", tone: "alert", title: "Careful", lines: ["Hot pan"] },
		{ kind: "callout", tone: "tip", title: "Salt", lines: ["A pinch first"] },
		{ kind: "quote", lines: ["said so"] },
	]);
	// Code that was never closed is still code.
	assert.equal(answerBlocks("```\nhalf")[0].text, "half");
});

test("bold, italics and code in the words; a card's title is slanted even unmarked", () => {
	assert.deepEqual(spans("**Price:** see *Trip to Baguio* or `x*y`"), [{ text: "Price:", as: "strong" }, { text: " see " }, { text: "Trip to Baguio", as: "em" }, { text: " or " }, { text: "x*y", as: "code" }]);
	assert.deepEqual(spans('In "Lola\'s Adobo" it says so', ["Lola's adobo"]), [{ text: "In " }, { text: "Lola's Adobo", as: "em" }, { text: " it says so" }]);
	assert.deepEqual(spans("Tea is 2 * 3 * 4", ["Tea"]), [{ text: "Tea is 2 * 3 * 4" }]);
	assert.deepEqual(spans("a <b>tag</b> stays text"), [{ text: "a <b>tag</b> stays text" }]);
});

let n = 0;
const uid = () => `o${++n}`;
test("offers keep only what they need, name cards that were sent, and never a private tag", () => {
	const got = offersFrom(
		[
			{ do: "tag", cards: [1, 2, 9], title: "x", text: "", words: "#Tea, private, hidden, Kitchen " },
			{ do: "tag", cards: [1], words: "nsfw" },
			{ do: "delete", cards: [] },
			{ do: "back", cards: [2, 1], words: "2027-02-30" },
		],
		["a", "b"],
		uid,
	);
	assert.deepEqual(got, [{ id: "o1", do: "tag", cards: ["a", "b"], tags: ["tea", "kitchen"] }]);
	assert.deepEqual(offersFrom([{ do: "back", cards: [2, 1], words: "2027-02-03" }], ["a", "b"], () => "x"), [{ id: "x", do: "back", cards: ["b", "a"], day: "2027-02-03" }]);
	assert.deepEqual(offersFrom([{ do: "pin", cards: [2, 1] }], ["a", "b"], () => "x"), [{ id: "x", do: "pin", cards: ["b"] }]);
	// Kept and read again, they are the same.
	assert.deepEqual(cleanOffers(got), got);
	assert.deepEqual(cleanOffers([{ id: "f", do: "find", words: "tea", found: ["a", 4] }]), [{ id: "f", do: "find", words: "tea", found: ["a"] }]);
});

test("a search for several words falls back to the cards with most of them", () => {
	const cards = ["garlic rice recipe", "garlic bread", "rice", "tea"].map((t, i) => ({ id: i, t }));
	const search = (w) => cards.filter((c) => c.t.includes(w));
	assert.deepEqual(findCards("garlic rice dinner", search).map((c) => c.id), [0]);
	assert.deepEqual(findCards("garlic", search).map((c) => c.id), [0, 1]);
	assert.deepEqual(findCards("nothing here", search), []);
});

test("an Index from a search needs a name and words, and keeps up to a hundred cards; a lost card's home stays with it", () => {
	const [g, l, bad] = [{ id: "1", do: "gather", title: "Tea", words: "tea", found: Array.from({ length: 120 }, (_, i) => `n${i}`) }, { id: "2", do: "lost", found: ["a", "b"], homes: { a: "i1", z: "i2", b: 4 } }, { id: "3", do: "gather", title: "Tea" }];
	const kept = cleanOffers([g, l, bad]);
	assert.equal(kept.length, 2);
	assert.equal(kept[0].found.length, 100);
	assert.deepEqual(kept[1], { id: "2", do: "lost", found: ["a", "b"], homes: { a: "i1" } });
});

test("an answer starts at ten words a second and gets faster; a skeleton shows for 3 to 5 seconds", () => {
	const { parts: [words, code, more], boxes, end } = arriveTimes([10, "piece", 300], [0, 2, 30]);
	assert.deepEqual(words.slice(0, 2), [0, 100]);
	const gaps = more.slice(1).map((t, i) => t - more[i]);
	assert.ok(gaps[0] < 100 && gaps.at(-1) === 25);
	assert.equal(code.end - code.start, 3000);
	assert.ok(code.start >= words.at(-1) && more[0] === code.end && end > more.at(-1));
	assert.deepEqual(boxes.map((b) => b.end - b.start), [3000, 4000, 5000]);
	assert.ok(boxes.every((b) => b.start === end));
});
