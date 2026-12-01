import assert from "node:assert/strict";
import { test } from "node:test";
import {
	blend,
	boxScore,
	colorScore,
	cosine,
	entry,
	entryWhy,
	insertEntry,
	lookScore,
	NONE,
	packEntry,
	quantize,
	removeEntry,
	resort,
	tagScore,
	tagWeights,
	threshold,
	timeScore,
	toLab,
	topEntries,
	unpackEntry,
	whyOf,
} from "../src/models/space-score.js";
import { cardsToGo, isPictureCard, parseSpace, pictureSources, plainWords, spaceHash, spaceReady, spaceText, withoutSpace } from "../src/models/space.js";

test("Only images excludes carousel cards", () => {
	const carousel = { id: "slides", body: "", article: { type: "carousel", title: "Slides", slides: [{ src: "https://example.com/a.png" }] } };
	assert.equal(isPictureCard(carousel), false);
	assert.equal(isPictureCard({ id: "picture", body: "![](https://example.com/a.png)" }), true);
});

const at = "2026-01-01T00:00:00.000Z";
const note = (id, body, extra = {}) => ({ id, body, title: "", createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...extra });

test("vectors: the same is 1, opposite is -1", () => {
	const a = quantize(new Float32Array([3, 4]));
	assert.ok(Math.abs(cosine(a, a) - 1) < 0.02);
	assert.ok(Math.abs(cosine(a, quantize(new Float32Array([-3, -4]))) + 1) < 0.02);
	assert.equal(a.length, 2);
	assert.ok(a instanceof Int8Array);
});

test("look: words beside words don't count, pictures beside words do", () => {
	assert.equal(lookScore(0.9, false, false), NONE);
	assert.ok(lookScore(0.3, true, false) > 0.9);
	assert.equal(lookScore(0.3, true, true), 0);
});

test("colors: the same colors are close, opposite ones far", () => {
	const red = [toLab("#ff0000")];
	assert.equal(colorScore(red, red), 1);
	assert.equal(colorScore(red, [toLab("#00ffff")]), 0);
	assert.equal(colorScore(null, red), NONE);
});

test("tags: rare shared tags count more than common ones", () => {
	const cards = [{ tags: ["rain", "home"] }, { tags: ["rain", "home"] }, { tags: ["home"] }, { tags: ["home"] }];
	const w = tagWeights(cards);
	assert.ok(w.get("rain") > w.get("home"));
	assert.equal(tagScore(["rain"], ["rain"], w), 1);
	assert.equal(tagScore([], ["rain"], w), 0);
	assert.ok(tagScore(["rain", "home"], ["rain"], w) > tagScore(["rain", "home"], ["home"], w));
});

test("boxes: more shared boxes pull closer", () => {
	assert.equal(boxScore(["a"], ["b"]), 0);
	assert.ok(boxScore(["a", "b"], ["a", "b"]) > boxScore(["a"], ["a"]));
});

test("time: same week, and the same day another year", () => {
	assert.equal(timeScore(100, 100), 1);
	assert.equal(timeScore(100, 140), 0);
	assert.equal(timeScore(100, 465), 0.7);
});

test("blend skips threads the two can't have", () => {
	const parts = [0.8, NONE, NONE, 0, 0, 0, 0];
	const full = [0.8, 0, 0, 0, 0, 0, 0];
	assert.ok(blend(parts) > blend(full));
	assert.deepEqual(whyOf([0.9, NONE, NONE, 0, 0.6, 0, 0]), ["meaning", "box"]);
});

test("lists: keep the best, refuse the weakest, take entries off", () => {
	let list = [];
	for (let i = 0; i < 5; i++) list = insertEntry(list, { to: `c${i}`, s: i * 10, parts: [0, 0, 0, 0, 0, 0, 0] }, 3) || list;
	assert.deepEqual(list.map((e) => e.to), ["c4", "c3", "c2"]);
	assert.equal(insertEntry(list, { to: "x", s: 5, parts: [0, 0, 0, 0, 0, 0, 0] }, 3), null);
	assert.equal(threshold(list, 3), 20);
	assert.equal(threshold(list, 4), -1);
	assert.deepEqual(removeEntry(list, "c3").map((e) => e.to), ["c4", "c2"]);
	assert.equal(removeEntry(list, "nope"), null);
	// The same card again with a new score moves.
	assert.deepEqual(insertEntry(list, { to: "c2", s: 99, parts: [0, 0, 0, 0, 0, 0, 0] }, 3).map((e) => e.to), ["c2", "c4", "c3"]);
	assert.equal(topEntries([{ to: "a", s: 1 }, { to: "b", s: 2 }], 1)[0].to, "b");
});

test("the vibe dial sorts the kept list again", () => {
	const a = entry("a", [1, NONE, NONE, 0, 0, 0, 0]);
	const b = entry("b", [0.2, NONE, NONE, 0, 1, 0, 0]);
	const byMeaning = resort([a, b], { meaning: 1, look: 0, color: 0, tags: 0, box: 0, links: 0, time: 0 });
	const byBox = resort([a, b], { meaning: 0.1, look: 0, color: 0, tags: 0, box: 1, links: 0, time: 0 });
	assert.equal(byMeaning[0].to, "a");
	assert.equal(byBox[0].to, "b");
	assert.deepEqual(entryWhy(b), ["box"]);
});

test("entries pack into short strings and back", () => {
	const e = entry("8b1e44a0", [0.9, NONE, 0.4, 0.3, 1, 0, 0]);
	const packed = packEntry(e);
	assert.match(packed, /^8b1e44a0:\d+:[0-9a-f]{14}$/);
	assert.deepEqual(unpackEntry(packed), e);
	assert.equal(unpackEntry("bad"), null);
	assert.equal(unpackEntry("ab12cd34:50:ffffffffffff99"), null);
});

test("what a card gives the AI ignores ticks and pictures", () => {
	const a = note("a", "- [ ] milk\n- [ ] eggs\n![x](https://x.com/a.jpg)");
	const b = note("a", "- [x] milk\n- [ ] eggs\n![x](https://x.com/a.jpg)");
	assert.equal(spaceHash(spaceText(a)), spaceHash(spaceText(b)));
	assert.equal(plainWords("**Hi** [[Trip]] [site](https://x.com)"), "Hi Trip site");
	assert.ok(spaceText(note("c", "body", { title: "Title", tags: ["rain"], article: { summary: "A summary" } })).startsWith("Title\nA summary"));
});

test("pictures: files first, then pasted, then the link card's", () => {
	const n = note("p", "![](https://x.com/b.jpg)", { attachments: [{ id: "f1", kind: "image", name: "a.jpg" }], article: { image: "https://x.com/c.jpg" } });
	assert.deepEqual(pictureSources(n), ["file:f1", "https://x.com/b.jpg", "https://x.com/c.jpg"]);
	assert.equal(isPictureCard(note("i", "![](https://x.com/b.jpg)")), true);
	assert.equal(isPictureCard(note("t", "Just words")), false);
});

test("Same Space opens at 50 cards", () => {
	assert.equal(spaceReady(49), false);
	assert.equal(spaceReady(50), true);
	assert.equal(cardsToGo(32), 18);
	assert.equal(cardsToGo(80), 0);
});

test("the space: search", () => {
	assert.deepEqual(parseSpace("space:3f2a9c1d"), { id: "3f2a9c1d", images: false });
	assert.deepEqual(parseSpace("space:3f2a9c1d+images #rain"), { id: "3f2a9c1d", images: true });
	assert.deepEqual(parseSpace("space: rainy window"), { words: "rainy window" });
	assert.equal(parseSpace("type:image"), null);
	assert.equal(withoutSpace("space:3f2a9c1d+images #rain"), "#rain");
});

import { packSpace, unpackSpace } from "../src/models/space-pack.js";

test("the Drive file: lists packed and read back, junk left out", () => {
	const rows = new Map([
		["aaaa1111", { id: "aaaa1111", at: "2026-11-01T00:00:00.000Z", all: [entry("bbbb2222", [0.9, NONE, NONE, 0, 0, 0, 0])], images: [entry("cccc3333", [0.5, 0.8, 0.4, 0, 0, 0, 0])] }],
		["bbbb2222", { id: "bbbb2222", at: "2026-11-01T00:00:00.000Z", all: [] }],
	]);
	const data = JSON.parse(JSON.stringify(packSpace([...rows.keys()], (id) => rows.get(id))));
	assert.deepEqual(Object.keys(data.cards), ["aaaa1111"]);
	const back = unpackSpace(data);
	assert.equal(back.length, 1);
	assert.deepEqual(back[0].all, rows.get("aaaa1111").all);
	assert.deepEqual(back[0].images, rows.get("aaaa1111").images);
	assert.deepEqual(unpackSpace({ app: "other", cards: {} }), []);
	assert.deepEqual(unpackSpace({ ...data, cards: { "BAD ID": data.cards.aaaa1111, ok123: ["x", ["nope"]] } }), []);
});

test("a card's pictures and their fingerprint are worked out once per note", async () => {
	const { pictureHash, pictureSources, spaceHash } = await import("../src/models/space.js");
	const pic = `data:image/webp;base64,${"A".repeat(5000)}`;
	const n = { id: "p1", body: `![](${pic})` };
	const first = pictureSources(n);
	assert.deepEqual([...first], [pic]);
	assert.equal(pictureSources(n), first, "the same list is handed back");
	assert.equal(pictureHash(n), spaceHash(pic), "the fingerprint is the same as before");
	// A changed note is a new object: its pictures are read again.
	const changed = { ...n, body: "![](https://example.com/a.jpg)" };
	assert.deepEqual([...pictureSources(changed)], ["https://example.com/a.jpg"]);
	assert.equal(pictureHash({ id: "p2", body: "no pictures" }), "");
});
