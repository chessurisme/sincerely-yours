import assert from "node:assert/strict";
import { test } from "node:test";
import { asksForPrivate, isPrivate, PRIVATE_TAGS_NOTE, withoutPrivate, withoutPrivateTags } from "../src/models/private-cards.js";
import { notesMatching, parseQuery, searchNotes } from "../src/models/search.js";

const at = "2026-01-01T00:00:00.000Z";
const note = (id, body, tags) => ({ id, body, title: "", createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...(tags ? { tags } : {}) });
const notes = [note("a", "apple pie"), note("b", "my apple passwords", ["private"]), note("c", "a painting", ["NSFW", "art"]), note("d", "diary", ["hidden"])];
const ids = (list) => list.map((n) => n.id);

test("a card with a private, nsfw or hidden tag is private", () => {
	assert.equal(isPrivate(notes[0]), false);
	assert.equal(isPrivate(notes[1]), true);
	assert.equal(isPrivate(notes[2]), true);
	assert.equal(isPrivate(notes[3]), true);
	assert.deepEqual(ids(withoutPrivate(notes)), ["a"]);
});

test("private cards stay out of the cards and of a search", () => {
	assert.deepEqual(ids(searchNotes(notes, "")), ["a"]);
	assert.deepEqual(ids(searchNotes(notes, "apple")), ["a"]);
	assert.deepEqual(ids(notesMatching(notes, "apple")), ["a"]);
	assert.deepEqual(ids(notesMatching(notes, "")), ["a"]);
});

test("searching the word, the tag or is:private shows them", () => {
	assert.equal(asksForPrivate(parseQuery("private")), true);
	assert.equal(asksForPrivate(parseQuery("#nsfw")), true);
	assert.equal(asksForPrivate(parseQuery("is:hidden")), true);
	assert.equal(asksForPrivate(parseQuery("apple")), false);
	assert.deepEqual(ids(searchNotes(notes, "is:private")), ["b", "c", "d"]);
	assert.deepEqual(ids(searchNotes(notes, "#nsfw")), ["c"]);
	assert.deepEqual(ids(searchNotes(notes, "private apple")), ["b"]);
});

test("the AI's tags never hide a card: the private ones are taken out", () => {
	assert.deepEqual(withoutPrivateTags(["travel", "Private", "nsfw", "hidden", "food"]), ["travel", "food"]);
	assert.deepEqual(withoutPrivateTags(undefined), []);
	// What the AI is told names all three.
	for (const t of ["private", "nsfw", "hidden"]) assert.ok(PRIVATE_TAGS_NOTE.includes(t));
});
