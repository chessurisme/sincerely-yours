// Feelings set by hand in the reader win over the AI's, sync with the card,
// and keep the card from being sent for feelings again. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardEmotions } from "../src/models/feelings.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { cardsToFeel } from "../src/services/feelings.js";

const note = (extra = {}) => ({ id: "n1", title: "", body: "A quiet walk by the sea, long enough to feel something.", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", dayKey: "2026-12-01", ...extra });

test("hand-set feelings win over the AI's", () => {
	assert.deepEqual(cardEmotions(note({ feelings: ["calm"], article: { emotions: ["angry"] } })), ["calm"]);
});

test("an empty hand-set list means none", () => {
	assert.deepEqual(cardEmotions(note({ feelings: [] })), []);
});

test("the schema keeps only feelings on the list, at most three", () => {
	const [n] = normalizeNotes([note({ feelings: ["Calm", "not a feeling", "nostalgic", "moved", "happy"] })]);
	assert.deepEqual(n.feelings, ["calm", "nostalgic", "moved"]);
});

test("a card with hand-set feelings is not sent for feelings", () => {
	assert.equal(cardsToFeel([note({ feelings: ["calm"] })]).length, 0);
});
