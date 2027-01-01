// A card's summary: one sentence and its points (models/summary.js), and how
// the server puts them together. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import summarize from "../api/summarize.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { buildSummary, kindWord, listLines, MAX_SUMMARY, nextItem, openWithKind, summaryWords } from "../src/models/summary.js";
import { setCheckboxInMarkdown } from "../src/utils/markdown.js";

test("a summary opens with This and the kind of card", () => {
	assert.equal(openWithKind("The article explains how to brew coffee.", "article"), "This article explains how to brew coffee.");
	assert.equal(openWithKind("A song about rain.", "music"), "A song about rain.");
	assert.equal(openWithKind("The picture shows a toucan.", "image"), "This image shows a toucan.");
	for (const same of ["This recipe makes soup.", "The book club meets on Friday.", "Este artículo explica cómo.", ""]) assert.equal(openWithKind(same, "article"), same);
	assert.deepEqual(["recipe", "x-post", "movies", "pdf", "checklist", "nope", undefined].map(kindWord), ["recipe", "X post", "movie", "document", "checklist", "card", "card"]);
});

test("the sentence and its points become light Markdown", () => {
	assert.equal(buildSummary("Six bright colors.", { heading: "Color Hex Codes:", style: "bullets", items: ["Sunshine: #FFCA26", "- Cream: #F3E8CC", " ", "Sunshine: #FFCA26"] }), "Six bright colors.\n\n### Color Hex Codes\n- Sunshine: #FFCA26\n- Cream: #F3E8CC");
	assert.equal(buildSummary("Brew it.", { heading: "", style: "numbers", items: ["Boil", "Pour"] }), "Brew it.\n\n1. Boil\n2. Pour");
	assert.equal(buildSummary("Ship it.", { heading: "To Do", style: "checkboxes", items: ["[x] Test", "Use <b> tags"] }), "Ship it.\n\n### To Do\n- [ ] Test\n- [ ] Use \\<b> tags");
	for (const none of [undefined, null, "x", { items: "x" }, { heading: "Empty", items: [] }]) assert.equal(buildSummary("Just this.", none), "Just this.");
	assert.equal(buildSummary("", { items: ["a"] }), "");
	assert.ok(buildSummary("x".repeat(9999), { items: Array.from({ length: 40 }, (_, i) => `${i} ${"y".repeat(900)}`) }).length <= MAX_SUMMARY);
});

test("the server answers with both in one summary", async () => {
	process.env.GEMINI_API_KEY = "test";
	let asked;
	globalThis.fetch = async (_url, opts) => {
		asked = JSON.parse(opts.body);
		const answer = { title: "Launch", summary: "This note is about launching on Friday.", points: { heading: "Checklist Items", style: "checkboxes", items: ["Rate limits", "Source maps off"] }, plot: "", tags: [], vibe: [], emotions: [], metadata: [] };
		return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), { status: 200 });
	};
	const r = { setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
	await summarize({ method: "POST", headers: { origin: "http://localhost:8080", "x-forwarded-for": "10.9.0.1" }, body: { type: "note", kind: "checklist", text: "Launch" } }, r);
	assert.equal(r.body.summary, "This note is about launching on Friday.\n\n### Checklist Items\n- [ ] Rate limits\n- [ ] Source maps off");
	assert.match(asked.systemInstruction.parts[0].text, /opens with the words 'This checklist'/);
	assert.equal(asked.generationConfig.responseSchema.properties.points.type, "OBJECT");
});

test("a card keeps the list, its ticks, and a plain reading of it", () => {
	const summary = setCheckboxInMarkdown("Ship it.\n\n### To Do\n- [ ] Test\n- [ ] Tag \\<b>", 1, true);
	const at = "2026-01-01T10:00:00.000Z";
	const [n] = normalizeNotes([{ id: "a", title: "", body: "x", createdAt: at, updatedAt: at, dayKey: "2026-01-01", summary }]);
	assert.equal(n.summary, "Ship it.\n\n### To Do\n- [ ] Test\n- [x] Tag \\<b>");
	assert.equal(summaryWords(n.summary), "Ship it. To Do Test Tag <b>");
	// An older summary reads exactly as before, so nothing is worked out again for it.
	assert.equal(summaryWords("1. An  old - one"), "1. An  old - one");
	assert.equal(summaryWords(undefined), "");
});

test("the list buttons and Enter, when writing by hand", () => {
	assert.equal(listLines("Milk\nEggs", "checkboxes"), "- [ ] Milk\n- [ ] Eggs");
	assert.equal(listLines("- [ ] Milk\n- [x] Eggs", "numbers"), "1. Milk\n2. Eggs");
	assert.equal(listLines("1. Milk\n2. Eggs", "numbers"), "Milk\nEggs");
	assert.equal(listLines("", "bullets"), "- ");
	assert.deepEqual(nextItem("- Milk"), { insert: "\n- " });
	assert.deepEqual(nextItem("9. Milk"), { insert: "\n10. " });
	assert.deepEqual(nextItem("- [x] Milk"), { insert: "\n- [ ] " });
	assert.deepEqual(nextItem("- [ ] "), { clear: true });
	assert.equal(nextItem("Milk"), null);
});
