// trimMarkdown and parseImageNote run on every card, many times over. Their
// answers must stay the same as before they were made fast, and a long note
// (or one with a pasted picture's megabytes of text) must not freeze the page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseImageNote, trimMarkdown } from "../src/utils/markdown.js";

// What trimMarkdown used to strip from the end, as one regex (slow on long notes).
const OLD_TRAILING = /(?:(?:^|\r?\n)[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*)+$/i;
const OLD_LEADING = /^(?:[ \t]*(?:<br\s*\/?>|&#x20;|&nbsp;|\\)?[ \t]*(?:\r?\n|$))+/i;
const oldTrim = (md) => (md ? md.replace(OLD_LEADING, "").replace(OLD_TRAILING, "").trim() : "");

test("trimMarkdown strips blank lines at the ends as before", () => {
	const cases = [
		"",
		"text",
		"text\n",
		"text\n\n<br />\n&nbsp;\n\\\n  \n",
		"<br>\n\ntext\n<br/>",
		"text\r\n<br />\r\n",
		"a\n\nb\n \t\n",
		"<br />\n<br />",
		"line\n  <br />  \nmore\n&#x20;",
		"keep \\\nthis",
		"x\n\\",
		"\n\n\n",
	];
	for (const md of cases) assert.equal(trimMarkdown(md), oldTrim(md), JSON.stringify(md));
});

test("a long note trims quickly", () => {
	const long = "word ".repeat(200000) + "\n" + "a\n".repeat(50000) + "<br />\n".repeat(10);
	const picture = "![](data:image/png;base64," + "A".repeat(3_000_000) + ")\n\n<br />\n";
	const t0 = performance.now();
	trimMarkdown(long);
	trimMarkdown(picture);
	if (process.env.PERFORMANCE_TESTS) assert.ok(performance.now() - t0 < 200, "trimming took too long");
});

test("parseImageNote: a picture note, and not one", () => {
	const pic = "![a cat](https://example.org/cat.png)\n\n<br />";
	assert.deepEqual(parseImageNote(pic), [{ src: "https://example.org/cat.png", alt: "a cat", caption: "" }]);
	assert.equal(parseImageNote(pic), parseImageNote(pic), "the same body's answer is remembered");
	assert.equal(parseImageNote("just words"), null);
	assert.equal(parseImageNote("words and ![x](https://example.org/x.png)"), null);
	assert.equal(parseImageNote(""), null);
});
