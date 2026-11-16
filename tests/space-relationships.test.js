import assert from "node:assert/strict";
import { test } from "node:test";
import { blend, entry, entryWhy, neighborsOf, NONE, quantize, relationshipScore } from "../src/models/space-score.js";
import { spaceText } from "../src/models/space.js";
import { moodCues, moodScore } from "../src/models/space-mood.js";
import { packEntry, unpackEntry } from "../src/models/space-score.js";
import { packSpace, unpackSpace } from "../src/models/space-pack.js";

test("a direct card link remains strong even when the cards use different words", () => {
	const linked = [0.12, NONE, NONE, 0, 0, 1, 0];
	const vocabulary = [0.8, NONE, NONE, 0, 0, 0, 0];
	assert.ok(blend(linked) < blend(vocabulary), "the previous linear mix buried the authored relationship");
	assert.ok(relationshipScore(linked) > relationshipScore(vocabulary));
	assert.equal(entryWhy(entry("linked", linked))[0], "links");
	assert.equal(relationshipScore(linked, { meaning: 1 }), blend(linked, { meaning: 1 }), "a meaning-only lens respects its chosen signals");
	assert.deepEqual(entryWhy(entry("linked", linked), { meaning: 1 }), [], "explanations do not claim a disabled signal contributed");
});

test("independent saved context reinforces a semantic connection", () => {
	const meaning = [0.55, NONE, NONE, 0, 0, 0, 0];
	const context = [0.55, NONE, NONE, 0.7, 0.6, 0, 0];
	assert.ok(relationshipScore(context) > relationshipScore(meaning) + 0.15);
});

test("being saved on the same day alone does not fill Same Space with unrelated cards", () => {
	const source = { id: "source", t: quantize([1, 0]), day: 100 };
	const unrelated = { id: "unrelated", t: quantize([0, 1]), day: 100 };
	assert.deepEqual(neighborsOf(source, [source, unrelated], new Map()), []);
});

test("long cards retain their tags, annotations, picture OCR and representative PDF text", () => {
	const text = spaceText({ title: "Reading room", body: "Long text. ".repeat(5000), tags: ["architecture"], annotation: "Notes about accessibility", pictureText: "Library opening hours", pdfText: { pages: [{ markdown: "## Daylight" }, { markdown: "## Acoustic planning" }, { markdown: "## Accessible entrances" }] } });
	assert.ok(text.includes("architecture"));
	assert.ok(text.includes("accessibility"));
	assert.ok(text.includes("Library opening hours"));
	assert.ok(text.includes("Acoustic planning") && text.includes("Accessible entrances"));
	assert.ok(text.length <= 2000);
});

test("a calm reading photo connects to a peaceful piece of music through atmosphere", () => {
	const photo = moodCues(["calm", "warm", "quiet"]), song = moodCues(["peaceful", "cozy", "gentle"]), concert = moodCues(["energetic", "playful"]);
	assert.ok(moodScore(photo, song) > 0.9);
	assert.equal(moodScore(photo, concert), 0);
	assert.equal(moodScore(photo, []), NONE, "missing feelings are unknown, rather than a contradiction");
	const calm = [0.4, 0.5, 0.6, 0, 0, 0, 0, moodScore(photo, song)];
	assert.ok(relationshipScore(calm) > relationshipScore([...calm.slice(0, 7), 0]));
	assert.deepEqual(unpackEntry(packEntry(entry("song", calm))), entry("song", calm));
	const row = { at: "2026-11-11T00:00:00Z", all: [entry("song", calm)] };
	assert.deepEqual(unpackSpace(packSpace(["photo"], () => row))[0].all, row.all, "Drive preserves the mood signal");
	assert.ok(unpackEntry("old:50:5000ff00000000"), "old seven-signal backups still read");
});

test("mood matching ignores filler words and does not treat negated cues as a match", () => {
	assert.deepEqual(moodCues(["a feeling of calm", "a warm atmosphere"]), ["calm", "cozy"]);
	assert.deepEqual(moodCues(["not calm", "without warmth"]), []);
	assert.equal(moodScore(moodCues(["a sense of excitement"]), moodCues(["a touch of sadness"])), 0);
});
