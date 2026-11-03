// Quote cards: which notes are a quotation, smart or lazy, with or without
// who said it after any dash. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuoteNote, quoteNoteMarkdown } from "../src/utils/markdown.js";

const kyle = { quote: "I love you!", author: "Kyle" };
const alone = { quote: "I love you!", author: "" };

test("lazy and smart quotes, with or without who said it", () => {
	assert.deepEqual(parseQuoteNote('"I love you!"\n—Kyle'), kyle);
	assert.deepEqual(parseQuoteNote('"I love you!"'), alone);
	assert.deepEqual(parseQuoteNote("“I love you!”\n— Kyle"), kyle);
	assert.deepEqual(parseQuoteNote("“I love you!”"), alone);
	assert.deepEqual(parseQuoteNote('"I love you!”\n-Kyle'), kyle);
	assert.deepEqual(parseQuoteNote("«Je t'aime»\n― Kyle"), { quote: "Je t'aime", author: "Kyle" });
});

test("any dash, with or without a space", () => {
	for (const dash of ["-", "- ", "–", "– ", "—", "— ", "--", "-- ", "―", "‒", "−", "\\-", "\\- "]) {
		assert.deepEqual(parseQuoteNote(`"I love you!"\n${dash}Kyle`), kyle, JSON.stringify(dash));
	}
});

test("as the editor saves it: blank lines and hard breaks between", () => {
	assert.deepEqual(parseQuoteNote('"I love you!"\n\n—Kyle'), kyle);
	assert.deepEqual(parseQuoteNote('"I love you!"\\\n—Kyle'), kyle);
	assert.deepEqual(parseQuoteNote('"I love you!"<br />\n—Kyle'), kyle);
});

test("doubled quote marks count once", () => {
	assert.deepEqual(parseQuoteNote('"“I love you!”"\n— Kyle'), kyle);
	assert.deepEqual(parseQuoteNote("““I love you!””"), alone);
});

test("not a quote card", () => {
	assert.equal(parseQuoteNote('He said "hi" to me'), null);
	assert.equal(parseQuoteNote('"Hi"\n\n"Bye"'), null);
	assert.equal(parseQuoteNote('"Hi" and more'), null);
	assert.equal(parseQuoteNote('""'), null);
	assert.equal(parseQuoteNote(""), null);
});

test("a quote written back reads the same", () => {
	assert.deepEqual(parseQuoteNote(quoteNoteMarkdown("I love you!", "Kyle")), kyle);
	assert.deepEqual(parseQuoteNote(quoteNoteMarkdown("I love you!")), alone);
});
