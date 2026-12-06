// Card 4f97df89's asks: the parts with rules of their own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { feelingsOf, spaceGroups, spaceRadius } from "../src/models/constellation.js";
import { pictureLinks, pictureSources } from "../src/models/space.js";
import { withoutWikipediaSuffix, normalizeNotes } from "../src/models/note-schema.js";
import { readTypedDateTime } from "../src/models/typed-date.js";
import { looksLikeMarkdown, richHtml } from "../src/utils/markdown-paste.js";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";

test("a star with feelings in two colors keeps both, the commoner first", () => {
	assert.deepEqual(feelingsOf(["sad", "happy", "lonely"]).length, 2);
	assert.deepEqual(feelingsOf([]), []);
	const [first] = feelingsOf(["sad", "lonely", "happy"]);
	assert.equal(first, feelingsOf(["sad"])[0], "the color most feelings are in leads");
});

test("the whole space sits in one circle per mood color, none overlapping", () => {
	const feelings = [...Array(40).fill("blue"), ...Array(12).fill("red"), ...Array(5).fill(""), ...Array(20).fill("yellow")];
	const { groups, of, extent } = spaceGroups(feelings);
	assert.equal(groups.length, 4);
	assert.equal(of[0].key, "blue");
	assert.equal(of[45].key, "red");
	for (const g of groups) assert.equal(g.r, spaceRadius(g.count));
	for (let i = 0; i < groups.length; i++)
		for (let j = i + 1; j < groups.length; j++) {
			const a = groups[i], b = groups[j];
			assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, `${a.key} and ${b.key} don't overlap`);
		}
	for (const g of groups) assert.ok(Math.hypot(g.x, g.y) + g.r <= extent + 1e-9);
	const one = spaceGroups(["green", "green"]);
	assert.deepEqual([one.groups[0].x, one.groups[0].y], [0, 0], "one color: one circle in the middle");
});

test("pictures in a note are found as the regex found them, quickly", () => {
	const re = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g;
	const bodies = ["![a](https://x.com/a.png) and ![b]( <data:image/png;base64,AAA>) ![c](d e) ![](x)\n![e]()", "![a](u)![b](v)", "none", "![a]( \n)"];
	for (const body of bodies) assert.deepEqual(pictureLinks(body), [...body.matchAll(re)].map((m) => m[1]));
	const big = `words\n\n![p](data:image/png;base64,${"A".repeat(400000)})\n\n![p](data:image/png;base64,${"A".repeat(400000)})`;
	assert.equal(pictureSources({ body: big }).length, 1, "the same picture twice counts once");
});

test("a page title loses its trailing “- Wikipedia”", () => {
	assert.equal(withoutWikipediaSuffix("Moon - Wikipedia"), "Moon");
	assert.equal(withoutWikipediaSuffix("Moon — Wikipedia"), "Moon");
	assert.equal(withoutWikipediaSuffix("Moon - Wikipedia, the free encyclopedia"), "Moon");
	assert.equal(withoutWikipediaSuffix("Wikipedia"), "Wikipedia");
	const [n] = normalizeNotes([{ id: "w1", title: "Moon - Wikipedia", body: "https://en.wikipedia.org/wiki/Moon", createdAt: "2026-01-01T00:00:00.000Z", article: { kind: "web", url: "https://en.wikipedia.org/wiki/Moon", title: "Moon - Wikipedia" } }]);
	assert.equal(n.title, "Moon");
	assert.equal(n.article.title, "Moon");
	const [plain] = normalizeNotes([{ id: "w2", title: "Why I left - Wikipedia", body: "x", createdAt: "2026-01-01T00:00:00.000Z" }]);
	assert.equal(plain.title, "Why I left - Wikipedia", "a note you wrote keeps its title");
});

test("a date and time can be typed", () => {
	const now = new Date(2026, 11, 6, 12, 0);
	const at = (text) => {
		const r = readTypedDateTime(text, now);
		return r && [r.date.getFullYear(), r.date.getMonth() + 1, r.date.getDate(), r.time];
	};
	assert.deepEqual(at("Dec 25 2025"), [2025, 12, 25, null]);
	assert.deepEqual(at("Dec 25 2025 3:30 pm"), [2025, 12, 25, [15, 30]]);
	assert.deepEqual(at("yesterday at 9pm"), [2026, 12, 5, [21, 0]]);
	assert.deepEqual(at("12/25/2025 07:05"), [2025, 12, 25, [7, 5]]);
	assert.deepEqual(at("14:00"), [2026, 12, 6, [14, 0]]);
	assert.deepEqual(at("Dec 5"), [2026, 12, 5, null], "a lone number is the day");
	assert.equal(at("someday"), null);
});

test("Markdown pasted as plain text is told apart from plain words", () => {
	assert.ok(looksLikeMarkdown("| A | B |\n| --- | --- |\n| 1 | 2 |"));
	assert.ok(looksLikeMarkdown("# Title\n\nWords"));
	assert.ok(looksLikeMarkdown("- one\n- two"));
	assert.ok(looksLikeMarkdown("Some **bold** words"));
	assert.ok(looksLikeMarkdown("See [the site](https://example.com)"));
	assert.ok(!looksLikeMarkdown("Just a sentence, nothing more."));
	assert.ok(!looksLikeMarkdown("A price - $5 - is fine"));
	assert.ok(richHtml("<p>Hi <strong>there</strong></p>"));
	assert.ok(!richHtml('<div><span style="color:red">code</span></div>'));
});

test("a long note is written as Markdown in a moment, the same as before", () => {
	const md = Array.from({ length: 6000 }, (_, i) => `Line ${i} with some words.`).join("\n\n");
	const doc = parseMarkdown(md);
	const t = performance.now();
	const out = serializeMarkdown(doc);
	assert.ok(performance.now() - t < 1500, "no longer the square of its length");
	assert.equal(out.trim(), md);
	// The escaped "!" before a link still works.
	assert.equal(serializeMarkdown(parseMarkdown("Wow\\![a](b)")).trim(), "Wow\\![a](b)");
});
