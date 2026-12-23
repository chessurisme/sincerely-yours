// What an Index plays, and where an Index sits.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardsInOrder, placesOf } from "../src/models/index-rules.js";

const at = (d) => `2026-01-${String(d).padStart(2, "0")}T00:00:00.000Z`;
const to = (kind, id, d = 1) => ({ kind, id, addedAt: at(d), by: "you" });
const index = (id, name, entries) => ({ id, name, entries, createdAt: at(1), updatedAt: at(1) });
const byId = (list) => new Map(list.map((x) => [x.id, x]));

test("an Index's cards in its page's order: sections first, each card once, loops never followed", () => {
	const indexes = [index("a", "Mix", [to("note", "n1", 1), to("note", "n2", 2), to("index", "b", 1)]), index("b", "Calm", [to("note", "n3", 1), to("note", "n1", 2), to("index", "a", 1)])];
	const notes = byId(["n1", "n2", "n3", "other"].map((id) => ({ id })));
	assert.deepEqual(cardsInOrder(indexes[0], notes, byId(indexes), {}).map((n) => n.id), ["n1", "n3", "n2"]);
});

test("a nested Index says every place it sits, with the way there", () => {
	const indexes = [index("a", "Work", [to("index", "b")]), index("b", "Clients", [to("index", "c")]), index("c", "Notes", []), index("d", "Home", [to("index", "c")])];
	assert.deepEqual(placesOf(indexes, "c").sort(), ["Home", "Work › Clients"]);
	assert.deepEqual(placesOf(indexes, "a"), []);
});

test("a loop from old data still gives an answer", () => {
	const indexes = [index("a", "A", [to("index", "b")]), index("b", "B", [to("index", "a")])];
	assert.equal(placesOf(indexes, "a").length, 1);
});
