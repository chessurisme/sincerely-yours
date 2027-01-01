// The doorway's phrase, Surprise Me's pick, and the themes found in what's saved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { doorPhrase, findThemes, partOfDay } from "../src/models/door.js";
import { whyOf, WHY_TITLE } from "../src/models/save-why.js";
import { agoLabel, dueCards, pickSurprise } from "../src/models/surprise.js";

const now = new Date(2026, 10, 10, 9, 0, 0);
const daysAgo = (d) => new Date(now - d * 86400000).toISOString();
const note = (id, days, extra = {}) => ({ id, title: `Card ${id}`, body: "words", createdAt: daysAgo(days), updatedAt: daysAgo(days), dayKey: daysAgo(days).slice(0, 10), ...extra });

test("the phrase fits the time of day", () => {
	assert.equal(partOfDay(7), "morning");
	assert.equal(partOfDay(23), "night");
	assert.equal(partOfDay(3), "night");
	assert.equal(doorPhrase({ name: "Kyle Angelo", hour: 7, rand: 0 }), "Coffee & Kyle");
	assert.equal(doorPhrase({ name: "Kyle", hour: 15, rand: 0 }), "Tea & Kyle");
});

test("with no name, phrases that need one are left out", () => {
	for (let r = 0; r < 1; r += 0.05) assert.equal(/\{name\}|&\s*$|,\s*$/.test(doorPhrase({ name: "", hour: 8, rand: r })), false);
	assert.equal(doorPhrase({ name: "", hour: 8, rand: 0.999 }), "Yours, truly");
});

test("the phrase is never the placeholder, and never the last one again", () => {
	for (let r = 0; r < 1; r += 0.01) {
		assert.notEqual(doorPhrase({ name: "Kyle", hour: 20, rand: r }), "Sincerely Yours");
		assert.notEqual(doorPhrase({ name: "Kyle", hour: 20, rand: r, not: "How was today?" }), "How was today?");
	}
});

test("how long ago, in words", () => {
	assert.equal(agoLabel(daysAgo(0), now), "today");
	assert.equal(agoLabel(daysAgo(5), now), "5 days ago");
	assert.equal(agoLabel(daysAgo(21), now), "3 weeks ago");
	assert.equal(agoLabel(daysAgo(90), now), "3 months ago");
	assert.equal(agoLabel(daysAgo(800), now), "2 years ago");
});

test("a surprise comes with a reason, and skips what was already shown", () => {
	const notes = [note("a", 100, { article: { title: "A link" } }), note("b", 200)];
	const got = pickSurprise(notes, { now, rand: () => 0 });
	assert.ok(got.note && got.why.length > 10);
	const next = pickSurprise(notes, { now, seen: new Set([got.note.id]), rand: () => 0 });
	assert.notEqual(next.note.id, got.note.id);
	assert.equal(pickSurprise([], { now }), null);
});

test("an old link still waiting says so", () => {
	const notes = [note("a", 100, { article: { title: "A link" } })];
	// rand 0.25 draws "waiting" first from the hat.
	const got = pickSurprise(notes, { now, rand: () => 0.25 });
	assert.equal(got.kind, "waiting");
	assert.match(got.why, /3 months ago/);
});

test("a card comes round a week, a month and a year after it was saved, once each time", () => {
	const ids = (shownAt = {}) => dueCards([note("new", 3), note("week", 7), note("month", 31), note("between", 20), note("year", 366)], { now, shownAt }).map((d) => d.note.id);
	// The one that just reached its round is first; one saved three days ago waits.
	assert.deepEqual(ids(), ["week", "month", "year", "between"]);
	// Shown since its last round: not again until the next one.
	assert.deepEqual(ids({ week: daysAgo(0).slice(0, 10), between: daysAgo(12).slice(0, 10) }), ["month", "year"]);
	// Shown before its last round: it comes again.
	assert.ok(ids({ month: daysAgo(20).slice(0, 10) }).includes("month"));
	assert.equal(dueCards([note("week", 7)], { now })[0].ago, "a week ago");
	assert.equal(dueCards([note("between", 20)], { now })[0].ago, "3 weeks ago");
});

test("a card that comes round says the person's own reason", () => {
	const notes = [note("a", 200), note("b", 7, { article: { title: "A link" } })];
	const got = pickSurprise(notes, { now, round: true, whyOf: () => "For the trip" });
	assert.equal(got.note.id, "b");
	assert.equal(got.own, true);
	assert.match(got.why, /You saved this a week ago\. Your reason: “For the trip”/);
	assert.match(pickSurprise(notes, { now, round: true }).why, /Does it still matter to you\?/);
	assert.equal(whyOf([{ title: "Other", body: "no" }, { title: WHY_TITLE, body: "For\n\nthe trip" }]), "For the trip");
	assert.equal(whyOf([]), "");
});

test("themes show only with enough cards, and only real groups", () => {
	const few = Array.from({ length: 10 }, (_, i) => note(`n${i}`, i, { tags: ["travel"] }));
	assert.deepEqual(findThemes(few), []);
	const many = Array.from({ length: 60 }, (_, i) => note(`n${i}`, i * 3, { tags: i < 8 ? ["travel"] : i < 10 ? ["rare"] : [] }));
	const themes = findThemes(many, { rand: () => 0 });
	const travel = themes.find((t) => t.key === "tag:travel");
	assert.ok(travel);
	assert.equal(travel.count, 8);
	assert.equal(travel.query, "#travel");
	assert.equal(themes.some((t) => t.key === "tag:rare"), false);
	// No more than two of one sort.
	const months = themes.filter((t) => t.key.startsWith("on:"));
	assert.ok(months.length <= 2);
});

test("a theme that is already a box is not offered again", () => {
	const many = Array.from({ length: 60 }, (_, i) => note(`n${i}`, i * 3, { tags: i < 8 ? ["travel"] : [] }));
	const themes = findThemes(many, { rand: () => 0, taken: new Set(["travel"]) });
	assert.equal(themes.some((t) => t.key === "tag:travel"), false);
});

// ── Surprise Me, beyond cards ───────────────────────────────────────────────
import { factSurprise, feelingSurprise, nextSurpriseKind, reflectionSurprise } from "../src/models/surprise.js";

const METER = { yellow: { label: "High energy, pleasant", words: ["Cheerful", "Curious"] }, blue: { label: "Low energy, unpleasant", words: ["Nostalgic", "Wistful", "Lonely", "Blue"] } };
const colorOf = (e) => (["cheerful", "curious"].includes(e) ? "yellow" : "blue");

test("a feeling surprise is counted from the cards", () => {
	const feelings = { a: ["nostalgic"], b: ["nostalgic", "wistful"], c: ["cheerful"], d: ["nostalgic"] };
	const notes = ["a", "b", "c", "d"].map((id, i) => note(id, i + 1));
	const o = { now, emotionsOf: (n) => feelings[n.id] || [], colorOf, colors: METER };
	// rand 0: the first way is tried first.
	const got = feelingSurprise(notes, { ...o, rand: () => 0 });
	assert.equal(got.kind, "feeling");
	assert.equal(got.title, "Lately: nostalgic");
	assert.match(got.text, /^3 of the 4 cards/);
	assert.deepEqual(got.action, { label: "See those cards", search: "mood:nostalgic" });
	// Too few cards with a feeling, or none: nothing to say.
	assert.equal(feelingSurprise(notes.slice(0, 2), o), null);
	assert.equal(feelingSurprise(notes, { now }), null);
});

test("a fact is only said when the cards bear it out", () => {
	assert.equal(factSurprise([note("a", 1)], { now }), null);
	const notes = Array.from({ length: 8 }, (_, i) => note(`n${i}`, i * 7, { tags: i < 4 ? ["travel"] : [] }));
	for (let r = 0; r < 1; r += 0.1) {
		const got = factSurprise(notes, { now, rand: () => r });
		assert.equal(got.kind, "fact");
		assert.ok(got.title && got.text);
		assert.equal(/undefined|NaN/.test(got.title + got.text), false);
	}
});

test("a question isn't asked twice while others are left", () => {
	const qs = ["One?", "Two?"];
	const first = reflectionSurprise(qs, { rand: () => 0 });
	assert.equal(first.title, "One?");
	assert.deepEqual(first.action, { label: "Write about it", write: "One?" });
	assert.equal(reflectionSurprise(qs, { rand: () => 0, asked: new Set(["One?"]) }).title, "Two?");
	assert.equal(reflectionSurprise([], {}), null);
});

test("a series is mostly cards, with other things between", () => {
	assert.equal(nextSurpriseKind(["card", "feeling"]), "card");
	assert.equal(nextSurpriseKind([], () => 0.1), "card");
	assert.notEqual(nextSurpriseKind(["card"], () => 0.9), "card");
	// Not the kind that came just before the last card.
	for (let r = 0.4; r < 1; r += 0.1) assert.notEqual(nextSurpriseKind(["fact", "card"], () => r), "fact");
});

test("Quick Note's words become a search without their marks", async () => {
	const { quickNoteQuery } = await import("../src/models/door.js");
	assert.equal(quickNoteQuery(""), "");
	assert.equal(quickNoteQuery("  \n "), "");
	assert.equal(quickNoteQuery("# Tomato *soup*\n\n- with basil"), "Tomato soup with basil");
	assert.equal(quickNoteQuery("see [the page](https://a.b) ![x](data:image/png;base64,AAA)"), "see the page");
	const long = quickNoteQuery("word ".repeat(60));
	assert.ok(long.length <= 120 && !long.endsWith(" "));
});

test("only a plain line counts as words just for a search", async () => {
	const { onlySearchWords } = await import("../src/models/door.js");
	const draft = (body, more) => ({ title: "", body, files: [], ...more });
	assert.ok(onlySearchWords(draft(" tomato  soup\n")));
	assert.ok(!onlySearchWords(draft("tomato\n\nsoup")));
	assert.ok(!onlySearchWords(draft("see [the page](https://a.b)")));
	assert.ok(!onlySearchWords(draft("word ".repeat(60))));
	assert.ok(!onlySearchWords(draft("tomato", { title: "Dinner" })));
	assert.ok(!onlySearchWords(draft("tomato", { files: [{}] })));
});
