// The finer parts of the search: dates, colors, where a link is from, who
// wrote it, Indexes, quotes and "-word".
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuery, searchNotes } from "../src/models/search.js";
import { colorFamily, colorNamed, parseWhen, rgbOf, whenRange } from "../src/models/search-when.js";
import { state } from "../src/models/state.js";

const now = new Date(2026, 10, 10, 9, 0, 0); // Tuesday, November 10th 2026
const note = (id, body, day, extra = {}) => ({ id, body, title: "", createdAt: `${day}T04:00:00.000Z`, updatedAt: `${day}T04:00:00.000Z`, dayKey: day, ...extra });
const notes = [
	note("a", "Apple pie from last week's market", "2026-11-09"),
	note("b", "Trip to the mountains", "2026-11-03", { tags: ["travel"] }),
	note("c", "#cc5500\n#1e90ff", "2026-10-20"),
	note("d", "", "2025-11-21", { title: "Slow photography", article: { type: "article", title: "How to elevate the medium", source: "nytimes.com", url: "https://www.nytimes.com/x", byline: "Ana Cruz" }, doneAt: "2026-01-01T00:00:00.000Z" }),
	note("e", "Rainy window, cold coffee", "2024-03-02", { tags: ["rain"] }),
];
const ids = (q) => searchNotes(notes, q).map((n) => n.id).sort().join("");

test("a day, a month and a year are read as ranges", () => {
	assert.deepEqual(parseWhen("2026-11-10", now), { from: "2026-11-10", to: "2026-11-10" });
	assert.deepEqual(parseWhen("2026-02", now), { from: "2026-02-01", to: "2026-02-28" });
	assert.deepEqual(parseWhen("2025", now), { from: "2025-01-01", to: "2025-12-31" });
	assert.equal(parseWhen("2026-13", now), null);
	assert.equal(parseWhen("soon", now), null);
});

test("today, weeks and months are counted from now", () => {
	assert.deepEqual(parseWhen("today", now), { from: "2026-11-10", to: "2026-11-10" });
	assert.deepEqual(parseWhen("this-week", now), { from: "2026-11-09", to: "2026-11-15" });
	assert.deepEqual(parseWhen("last week", now), { from: "2026-11-02", to: "2026-11-08" });
	assert.deepEqual(parseWhen("last-month", now), { from: "2026-10-01", to: "2026-10-31" });
	assert.deepEqual(parseWhen("7d", now), { from: "2026-11-03", to: "2026-11-10" });
	assert.deepEqual(parseWhen("nov", now), { month: 10 });
	assert.deepEqual(parseWhen("nov-2025", now), { from: "2025-11-01", to: "2025-11-30" });
});

test("before, after and since open one end", () => {
	assert.deepEqual(whenRange("before", "2026", now), { from: "", to: "2025-12-31" });
	assert.deepEqual(whenRange("after", "2026-10", now), { from: "2026-11-01", to: "" });
	assert.deepEqual(whenRange("since", "last-month", now), { from: "2026-10-01", to: "" });
});

test("a search by date finds the cards saved then", () => {
	const q = (text) => notes.filter((n) => searchNotes([n], text).length).map((n) => n.id).join("");
	assert.equal(parseQuery("on:2026-11", now).dates.length, 1);
	assert.equal(q("on:2026-11"), "ab");
	assert.equal(q("before:2026"), "de");
	assert.equal(q("on:november"), "abd");
	assert.equal(q("on:2024"), "e");
});

test("a date still being typed asks for nothing", () => {
	assert.equal(parseQuery("on:20", now).dates.length, 0);
	assert.equal(parseQuery("on:", now).dates.length, 0);
});

test("a plain date finds the days, and the words too", () => {
	const q = parseQuery("pie last week", now);
	assert.deepEqual(q.words, ["pie"]);
	assert.equal(q.dates[0].words, "last week");
	// "a" was saved this week, but says "last week".
	assert.equal(searchNotes(notes, "last week").some((n) => n.id === "a"), true);
});

test("colors: by name and by code", () => {
	assert.equal(colorFamily(rgbOf("#cc5500")), "orange");
	assert.equal(colorFamily(rgbOf("#1e90ff")), "blue");
	assert.equal(colorFamily(rgbOf("#888")), "gray");
	assert.equal(colorFamily(rgbOf("hsl(120, 60%, 40%)")), "green");
	assert.deepEqual(colorNamed("grey"), { name: "gray" });
	assert.equal(colorNamed("loud"), null);
	assert.equal(ids("color:orange"), "c");
	assert.equal(ids("color:#cc5804"), "c");
	assert.equal(ids("color:green"), "");
});

test("from:, by:, title: and is:", () => {
	assert.equal(ids("from:nytimes"), "d");
	assert.equal(ids("by:ana"), "d");
	assert.equal(ids("title:photography"), "d");
	assert.equal(ids("title:mountains"), "");
	assert.equal(ids("is:done"), "d");
	assert.equal(ids("is:mine"), "abce");
	assert.equal(ids("is:untagged is:mine"), "ac");
});

test("quotes keep words together, and a minus leaves cards out", () => {
	assert.equal(ids('"cold coffee"'), "e");
	assert.equal(ids('"coffee cold"'), "");
	assert.equal(ids("is:mine -pie -rainy"), "bc");
});

test("in: finds the cards in an Index, its sections' too", () => {
	const at = "2026-01-01T00:00:00.000Z";
	const to = (kind, id) => ({ kind, id, addedAt: at, by: "you" });
	state.indexes = [
		{ id: "x", name: "Far Away", entries: [to("note", "a"), to("index", "y")], createdAt: at, updatedAt: at },
		{ id: "y", name: "Hills", entries: [to("note", "b")], createdAt: at, updatedAt: at },
	];
	assert.equal(ids("in:far-away"), "ab");
	assert.equal(ids("box:hills"), "b");
	assert.equal(ids("is:unlisted"), "cde");
	assert.equal(ids("is:unboxed"), "cde");
	state.indexes = [];
});

test("either word, text:, object:, format: and a day of any year", () => {
	const more = [
		note("p", "A photo day\n![](data:image/jpeg;base64,AAAA)", "2025-05-19", { tags: ["car"], pictureText: "Stop sign" }),
		note("q", "My car manual", "2026-05-20", { attachments: [{ id: "f", name: "manual.PDF", type: "application/pdf" }] }),
		note("r", "Cats sleep", "2026-01-02"),
		note("s", "Dogs run", "2024-05-19"),
	];
	const find = (q) => searchNotes(more, q).map((n) => n.id).sort().join("");
	assert.equal(find("cats || dogs"), "rs");
	assert.equal(find('cats || "dogs run" sleep'), "r");
	assert.equal(find("car"), "pq");
	assert.equal(find("text:car"), "q");
	assert.equal(find("text:stop"), "p");
	assert.equal(find("object:car"), "p");
	assert.equal(find("format:pdf"), "q");
	assert.equal(find("format:jpeg"), "p");
	assert.equal(find("May 19th"), "ps");
	assert.equal(find("may 19 2025"), "p");
	assert.equal(parseWhen("february 30", now), null);
});

test("is:main leaves nested cards out; one whose card is gone is a card of its own", () => {
	const all = [note("m", "Trip", "2026-01-01"), note("k", "Trip packing", "2026-01-01", { parentId: "m" }), note("o", "Trip ideas", "2026-01-01", { parentId: "gone" })];
	state.notes = all;
	const find = (q) => searchNotes(all, q).map((n) => n.id).sort().join("");
	assert.equal(find("trip"), "kmo");
	assert.equal(find("trip is:main"), "mo");
	assert.equal(find("trip is:nested"), "k");
	state.notes = [];
});

// ── Colors in pictures ──────────────────────────────────────────────────────
import { mainColors, setPictureColors } from "../src/models/picture-colors.js";
import { plainColor } from "../src/models/search-when.js";

test("a picture's main colors are counted from its pixels", () => {
	// 90 blue pixels, 10 red ones (enough to count), 2 green (a speck: not).
	const px = [];
	for (let i = 0; i < 90; i++) px.push(30, 100, 230, 255);
	for (let i = 0; i < 10; i++) px.push(220, 30, 30, 255);
	for (let i = 0; i < 2; i++) px.push(20, 200, 40, 255);
	for (let i = 0; i < 50; i++) px.push(0, 0, 0, 0); // see-through: left out
	const colors = mainColors(new Uint8ClampedArray(px));
	assert.deepEqual(colors, [[30, 100, 230], [220, 30, 30]]);
	assert.deepEqual(mainColors(new Uint8ClampedArray([0, 0, 0, 0])), []);
});

test("a color typed as a word finds pictures of it, and cards that say it", () => {
	const pic = note("p", "", "2026-05-01", { attachments: [{ id: "f1", kind: "image", name: "sky.jpg" }] });
	const says = note("s", "Feeling blue today", "2026-05-02");
	const other = note("o", "Nothing here", "2026-05-03");
	setPictureColors("p", "h", [[30, 100, 230], [240, 240, 240]]);
	const found = (q) => searchNotes([pic, says, other], q).map((n) => n.id).join("");
	assert.equal(found("blue"), "ps");
	assert.equal(found("color:blue"), "p");
	assert.equal(found("color:white"), "p");
	assert.equal(found("red"), "");
	// An HTML name is its own color, not a whole family.
	setPictureColors("p", "h", [[0, 0, 128]]);
	assert.equal(found("navy"), "p");
	assert.equal(found("skyblue"), "");
});

test("everyday words that are also colors stay words", () => {
	assert.equal(plainColor("salmon"), null);
	assert.equal(plainColor("olive"), null);
	assert.deepEqual(plainColor("grey"), { name: "gray" });
	assert.ok(plainColor("crimson").rgb);
	assert.equal(plainColor("blues"), null);
});
