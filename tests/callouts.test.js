// Callout colors and presets (models/callouts.js), and Markdown files shared
// in from other apps becoming notes (models/markdown-file.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { calloutMarker, normalizeCallouts, parseCalloutMarker } from "../src/models/callouts.js";
import { isMarkdownFile, markdownFileToNote } from "../src/models/markdown-file.js";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";

const roundTrip = (md) => serializeMarkdown(parseMarkdown(md)).trimEnd();

test("a callout keeps its color through the editor", () => {
	for (const md of ["> [!info|blue]\n> Read this", "> [!pencil]\n> No color", "> [!💡|yellow]\n> Emoji"]) assert.equal(roundTrip(md), md);
	const node = parseMarkdown("> [!triangle-alert|orange]\n> Careful").firstChild;
	assert.deepEqual({ ...node.attrs }, { icon: "triangle-alert", color: "orange" });
});

test("an unknown color is dropped", () => {
	assert.deepEqual(parseCalloutMarker("info|chartreuse"), { icon: "info", color: "" });
	assert.equal(calloutMarker("info", "chartreuse"), "info");
});

test("GitHub and Obsidian callouts become presets", () => {
	assert.deepEqual(parseCalloutMarker("WARNING"), { icon: "triangle-alert", color: "orange" });
	assert.deepEqual(parseCalloutMarker("NOTE"), { icon: "info", color: "blue" });
	assert.deepEqual(parseCalloutMarker("danger"), { icon: "octagon-alert", color: "red" });
	// A lowercase Lucide name the app saved stays that icon.
	assert.deepEqual(parseCalloutMarker("info"), { icon: "info", color: "" });
	assert.deepEqual(parseCalloutMarker("bug"), { icon: "bug", color: "" });
});

test("an Obsidian callout's title and fold mark are kept tidy", () => {
	assert.equal(normalizeCallouts("> [!tip]- Try this\n> Body"), "> [!lightbulb|green]\n> **Try this**\n> Body");
	assert.equal(normalizeCallouts("> [!CAUTION]\n> Hot"), "> [!octagon-alert|red]\n> Hot");
});

test("Markdown files are known by name or type", () => {
	assert.ok(isMarkdownFile({ name: "Trip.md", type: "" }));
	assert.ok(isMarkdownFile({ name: "x", type: "text/markdown" }));
	assert.ok(!isMarkdownFile({ name: "photo.jpg", type: "image/jpeg" }));
});

test("a Markdown file's title comes from front matter, a heading or its name", () => {
	assert.deepEqual(markdownFileToNote("a.md", "---\ntitle: \"My trip\"\ntags: [x]\n---\n# My trip\n\nDay one"), { title: "My trip", body: "Day one" });
	assert.deepEqual(markdownFileToNote("a.md", "# Groceries\n\n- milk"), { title: "Groceries", body: "- milk" });
	assert.deepEqual(markdownFileToNote("weekend_plans.md", "Just text"), { title: "weekend plans", body: "Just text" });
	assert.deepEqual(markdownFileToNote("README.md", "Hello"), { title: "", body: "Hello" });
});

test("a callout can have a color of the person's own", () => {
	assert.equal(roundTrip("> [!star|#8a2be2]\n> Mine"), "> [!star|#8a2be2]\n> Mine");
	assert.deepEqual(parseCalloutMarker("star|#8A2BE2"), { icon: "star", color: "#8a2be2" });
	assert.deepEqual(parseCalloutMarker("star|#12"), { icon: "star", color: "" });
});

// Lists, checkboxes and pictures inside a callout: they keep their place when
// saved, and a tick on a box in a callout reaches that box, not another.
import { setCheckboxInMarkdown } from "../src/utils/markdown.js";

test("callouts: lists, checkboxes and a picture inside one save as they were", () => {
	const md = "> [!info]\n> Intro\n>\n> - one\n> - two\n>   - nested\n>\n> 1. first\n> 2. second\n>\n> - [ ] task one\n> - [x] task two\n>\n> ![a picture](data:image/png;base64,AAAA)";
	const doc = parseMarkdown(md);
	const kids = [];
	doc.firstChild.forEach((n) => kids.push(n.type.name));
	assert.deepEqual(kids, ["paragraph", "bullet_list", "ordered_list", "bullet_list", "paragraph"], "everything stays in the callout");
	assert.equal(serializeMarkdown(doc), md);
});

test("callouts: a tick on a box inside one changes that box", () => {
	const md = "> [!info]\n> - [ ] task one\n> - [ ] task two\n\n```\n- [ ] code, not a box\n```\n\n- [ ] outside";
	assert.match(setCheckboxInMarkdown(md, 1, true), /^> - \[x\] task two$/m);
	assert.match(setCheckboxInMarkdown(md, 1, true), /^> - \[ \] task one$/m);
	assert.match(setCheckboxInMarkdown(md, 2, true), /^- \[x\] outside$/m, "a line in a code block isn't a box");
	assert.match(setCheckboxInMarkdown(md, 2, true), /^- \[ \] code, not a box$/m);
	assert.equal(setCheckboxInMarkdown(setCheckboxInMarkdown(md, 0, true), 0, false), md);
});

test("callouts: a code block closes only on its own kind of fence, as the cards draw it", () => {
	// A ~~~ line inside ``` and a ``` line inside ```` are both code, so the
	// card shows three boxes: one, two and three.
	const md = "- [ ] one\n```\n~~~\n- [ ] code\n```\n- [ ] two\n\n````\n```\n- [ ] more code\n````\n- [ ] three";
	assert.match(setCheckboxInMarkdown(md, 1, true), /^- \[x\] two$/m);
	assert.match(setCheckboxInMarkdown(md, 1, true), /^- \[ \] code$/m);
	assert.match(setCheckboxInMarkdown(md, 2, true), /^- \[x\] three$/m);
	assert.match(setCheckboxInMarkdown(md, 2, true), /^- \[ \] more code$/m);
});
