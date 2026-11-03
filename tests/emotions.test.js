import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEmotions, MOODS, moodOf } from "../src/config/emotions.js";
import { searchNotes } from "../src/models/search.js";
import { spaceText } from "../src/models/space.js";

const at = "2026-01-01T00:00:00.000Z";
const card = (id, emotions) => ({ id, body: "", title: id, createdAt: at, updatedAt: at, dayKey: "2026-01-01", article: { title: id, source: "x", summary: "", emotions } });
const cards = [card("letters", ["nostalgic", "wistful"]), card("beach", ["carefree", "joyful"]), card("deadline", ["stressed", "burned out"])];
const ids = (list) => list.map((n) => n.id);

test("each emotion is in one color only", () => {
	const seen = new Set();
	for (const { words } of Object.values(MOODS))
		for (const w of words) {
			assert.ok(!seen.has(w.toLowerCase()), w);
			seen.add(w.toLowerCase());
		}
	assert.equal(moodOf("Nostalgic"), "blue");
	assert.equal(moodOf("in love"), "yellow");
});

test("only emotions on the list are kept, each once, at most three", () => {
	assert.deepEqual(cleanEmotions(["Nostalgic", "sadish", "nostalgic", "Burned  out", "Calm", "Happy"]), ["nostalgic", "burned out", "calm"]);
	assert.deepEqual(cleanEmotions("calm"), []);
});

test("mood: finds cards by color", () => {
	assert.deepEqual(ids(searchNotes(cards, "mood:blue")), ["letters", "deadline"]);
	assert.deepEqual(ids(searchNotes(cards, "mood:green")), ["beach"]);
	assert.deepEqual(ids(searchNotes(cards, "mood:red")), ["deadline"]);
});

test("mood: finds cards by emotion, or the start of one while typing", () => {
	assert.deepEqual(ids(searchNotes(cards, "mood:nost")), ["letters"]);
	assert.deepEqual(ids(searchNotes(cards, "mood:nostalgic")), ["letters"]);
	assert.deepEqual(ids(searchNotes(cards, "mood:burned-out")), ["deadline"]);
	// "mood:re" was a start of an emotion; "mood:red" is a color, not a narrower search.
	assert.deepEqual(ids(searchNotes(cards, "mood:re")), []);
	assert.deepEqual(ids(searchNotes(cards, "mood:red")), ["deadline"]);
});

test("an emotion on its own is a word the search finds", () => {
	assert.deepEqual(ids(searchNotes(cards, "wistful")), ["letters"]);
});

test("Same Space reads a card's emotions", () => {
	assert.match(spaceText(cards[0]), /Feels nostalgic, wistful/);
});

test("feelings found for a note are searched and read like a card's own", async () => {
	const { loadFeelingsData, cardEmotions } = await import("../src/models/feelings.js");
	const journal = { id: "j", body: "Walked past our old school.", title: "", createdAt: at, updatedAt: at, dayKey: "2026-01-01" };
	assert.deepEqual(ids(searchNotes([journal], "mood:blue")), []);
	loadFeelingsData({ j: { e: ["Nostalgic", "bogus"], h: "x" } });
	assert.deepEqual(cardEmotions(journal), ["nostalgic"]);
	assert.deepEqual(ids(searchNotes([journal], "mood:blue")), ["j"]);
	assert.deepEqual(ids(searchNotes([journal], "nostalgic")), ["j"]);
	// A link card's own feelings come first.
	loadFeelingsData({ letters: { e: ["happy"], h: "x" } });
	assert.deepEqual(cardEmotions(cards[0]), ["nostalgic", "wistful"]);
	loadFeelingsData({});
});
