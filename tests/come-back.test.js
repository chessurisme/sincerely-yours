// A card that comes back on a day the person picks, and what was saved the same day.
import assert from "node:assert/strict";
import test from "node:test";
import { backChoices, cardsBack, cleanBackOn, nextTime, withBackOn } from "../src/models/come-back.js";
import { copyIntoCard } from "../src/models/child-cards.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { sameDayCards } from "../src/models/same-day.js";

const now = new Date(2026, 11, 22, 10); // a Tuesday
const card = (id, more = {}) => ({ id, title: id, body: "words", createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", dayKey: "2026-12-01", ...more });

test("a card is back on its day and after it, never before", () => {
	const notes = [card("today", { backOn: "2026-12-22" }), card("late", { backOn: "2026-12-20" }), card("soon", { backOn: "2026-12-23" }), card("none")];
	assert.deepEqual(cardsBack(notes, now).map((n) => n.id), ["today", "late"]);
});

test("setting a day makes a new card, and an empty day takes it off", () => {
	const plain = card("a");
	const set = withBackOn(plain, "2026-12-26", now);
	assert.equal(set.backOn, "2026-12-26");
	assert.equal(set.updatedAt, now.toISOString());
	assert.equal("backOn" in plain, false);
	assert.equal("backOn" in withBackOn(set, "", now), false);
});

test("the day outlives a sync or an import, and a broken one is dropped", () => {
	assert.equal(normalizeNotes([card("a", { backOn: "2026-12-26" })])[0].backOn, "2026-12-26");
	for (const bad of ["2026-02-31", "soon", 5, null]) {
		assert.equal(cleanBackOn(bad), "");
		assert.equal("backOn" in normalizeNotes([card("a", { backOn: bad })])[0], false);
	}
});

test("the days offered are ahead and never the same day twice", () => {
	assert.deepEqual(backChoices(now).map((c) => c.day), ["2026-12-23", "2026-12-26", "2026-12-29"]);
	// On a Friday tomorrow is Saturday; on a Saturday the next one is a week away.
	assert.deepEqual(backChoices(new Date(2026, 11, 25)).map((c) => c.label), ["Tomorrow", "In a week"]);
	assert.deepEqual(backChoices(new Date(2026, 11, 26)).map((c) => c.label), ["Tomorrow", "Saturday"]);
});

test("a typed day that has gone by means next year, unless a year was typed", () => {
	const jan5 = new Date(2026, 0, 5);
	assert.equal(nextTime(jan5, "Jan 5", now).getFullYear(), 2027);
	assert.equal(nextTime(jan5, "1/5", now).getFullYear(), 2027);
	assert.equal(nextTime(jan5, "Jan 5 2026", now), jan5);
	assert.equal(nextTime(jan5, "1/5/26", now), jan5);
	const dec25 = new Date(2026, 11, 25);
	assert.equal(nextTime(dec25, "Dec 25", now), dec25);
});

test("a copy of a card does not come back too", () => {
	const notes = [card("a", { backOn: "2026-12-26" }), card("b")];
	assert.equal("backOn" in copyIntoCard(notes, notes[0], "b", "c", now.toISOString()), false);
});

test("the same day: nearest first, without its own notes, its card or private cards", () => {
	const at = (h) => `2026-12-01T${h}:00:00.000Z`;
	const notes = [
		card("me", { createdAt: at("10") }),
		card("far", { createdAt: at("02") }),
		card("near", { createdAt: at("11") }),
		card("note", { createdAt: at("10"), parentId: "me" }),
		card("secret", { createdAt: at("10"), tags: ["private"] }),
		card("other", { createdAt: "2026-12-02T10:00:00.000Z", dayKey: "2026-12-02" }),
	];
	assert.deepEqual(sameDayCards(notes, notes[0]).map((n) => n.id), ["near", "far"]);
	assert.deepEqual(sameDayCards(notes, notes[3]).map((n) => n.id), ["near", "far"]);
});
