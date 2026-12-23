// What goes to the AI without a tap: pictures and links do, a person's own
// writing never does (models/ai-auto.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTO_TRIES, autoParts, isPictureCard, mayTryAgain } from "../src/models/ai-auto.js";

const ALL = ["summary", "look", "note", "title", "words", "feelings"];
const picture = { id: "p1", name: "photo.png", type: "image/png", kind: "image" };
const card = (extra = {}) => ({ id: "n1", title: "", body: "", tags: [], createdAt: "2026-12-20T00:00:00.000Z", ...extra });

test("a card that is only a picture is looked at, however it came in", () => {
	for (const n of [
		card({ attachments: [picture] }), // dropped or uploaded
		card({ attachments: [picture, { ...picture, id: "p2" }] }), // several at once
		card({ attachments: [picture], title: "My trip" }), // with a title
		card({ body: "![a](data:image/png;base64,AAAA)" }), // pasted
		card({ body: "https://example.com/page", attachments: [picture] }), // shared with its page's address
	]) {
		assert.equal(isPictureCard(n), true);
		assert.deepEqual(autoParts(n, ALL), ["look", "title", "words"]);
	}
});

test("a written note never goes on its own; with a picture, only the picture does", () => {
	assert.deepEqual(autoParts(card({ body: "Dear diary, today was long." }), ALL), ["words"]);
	assert.deepEqual(autoParts(card({ body: "Dear diary, today was long." }), ["note", "feelings"]), []);
	assert.deepEqual(autoParts(card({ body: "At the beach", attachments: [picture] }), ALL), ["words"]);
});

test("a link card gets all it is missing", () => {
	assert.deepEqual(autoParts(card({ article: { type: "article" } }), ALL), ALL);
});

test("a locked or private card never goes on its own", () => {
	assert.deepEqual(autoParts(card({ attachments: [picture], aiLocked: true }), ALL), []);
	assert.deepEqual(autoParts(card({ attachments: [picture], tags: ["private"] }), ALL), []);
	assert.deepEqual(autoParts(card({ article: { type: "article" }, tags: ["nsfw"] }), ALL), []);
});

test("a card is tried again for a week, a few times at most", () => {
	const now = Date.parse("2026-12-23T00:00:00.000Z");
	assert.equal(mayTryAgain(card(), 0, now), true);
	assert.equal(mayTryAgain(card(), AUTO_TRIES, now), false);
	assert.equal(mayTryAgain(card({ createdAt: "2026-12-01T00:00:00.000Z" }), 0, now), false);
});
