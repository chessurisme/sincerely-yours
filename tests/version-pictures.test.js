// A card's earlier versions keep each photo once, and never lose one (wiki: editor, "Photos in a card").
import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/models/db.js";
import { combineNotes } from "../src/models/note-combine.js";
import { saveNoteChange } from "../src/models/note-commands.js";
import { state } from "../src/models/state.js";
import { healVersions, numberedPictures, packVersions, wholeBody } from "../src/models/version-pictures.js";
import { withVersion } from "../src/models/versions.js";
import { findDuplicate } from "../src/models/duplicates.js";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";
import { noteText } from "../src/models/note.js";
import { plainWords } from "../src/models/space.js";
import { parseTableNote } from "../src/utils/note-kinds.js";
import { normalizeTasks } from "../src/utils/tasks.js";
import { isEmptyMarkdown, parseImageNote, trimMarkdown } from "../src/utils/markdown.js";

const photo = (letter) => `data:image/jpeg;base64,/9j/${letter.repeat(6000)}==`;
const pic = (letter) => `![](${photo(letter)})`;
const at = (m) => `2026-01-01T00:${String(m).padStart(2, "0")}:00.000Z`;
const card = (body, extra = {}) => ({ id: "c", title: "Board", body, createdAt: at(0), updatedAt: at(0), dayKey: "2026-01-01", tags: [], ...extra });
const edit = (n, body, m) => ({ ...n, body, versions: withVersion(n, body), updatedAt: at(m), editedAt: at(m) });
const size = (n) => JSON.stringify(n).length;

test("twenty edits of a card with photos keep one copy of each photo", () => {
	const first = card(`Start\n\n${pic("A")}\n\n${pic("B")}`);
	let n = first;
	for (let i = 1; i <= 25; i++) n = edit(n, `Start ${i}\n\n${pic("A")}\n\n${pic("B")}`, i);
	assert.equal(n.versions.length, 20);
	assert.ok(size(n) < size(first) + 20 * 400, `${size(n)} against ${size(first)}`);
	assert.equal(wholeBody(n, n.versions[0]), `Start 24\n\n${pic("A")}\n\n${pic("B")}`);
	assert.equal(wholeBody(n, n.versions[19]), `Start 5\n\n${pic("A")}\n\n${pic("B")}`);
});

test("a photo taken off the card stays whole in its history, in the newest version that had it", () => {
	const a = card(`One ${pic("A")} ${pic("B")}`);
	const b = edit(a, `Two ${pic("A")} ${pic("B")}`, 1);
	const c = edit(b, `Three ${pic("B")}`, 2);
	assert.ok(c.versions[0].body.includes(photo("A")));
	assert.ok(!c.versions[1].body.includes(photo("A")));
	assert.equal(wholeBody(c, c.versions[1]), a.body);
	assert.equal(wholeBody(c, c.versions[0]), b.body);
});

test("a save that keeps no version (autosave, an AI's change) can't drop a photo its history leans on", async () => {
	await db.wipe();
	const a = card(`One ${pic("A")}`);
	const b = edit(a, `Two ${pic("A")}`, 1);
	await db.commit({ put: [b] });
	state.notes = await db.allNotes();
	const gone = await saveNoteChange({ ...state.notes[0], body: "Three, no photo", updatedAt: at(2) }, { base: state.notes[0], source: "autosave" });
	assert.equal(gone.body, "Three, no photo");
	assert.equal(wholeBody(gone, gone.versions[0]), a.body);
	assert.equal(wholeBody(await db.getNote("c"), (await db.getNote("c")).versions[0]), a.body);
	const words = { ...gone, body: "Four", updatedAt: at(3) };
	assert.equal(healVersions(words, [words, gone], gone), words, "nothing to put back, so nothing is made again");
});

test("two devices' histories join with every photo, the same on both, and only once", () => {
	const a = card(`One ${pic("A")}`);
	const here = edit(a, `Here ${pic("B")}`, 5);
	const there = edit(a, `There ${pic("A")}`, 6);
	const one = combineNotes(here, there);
	assert.deepEqual(one, combineNotes(there, here));
	assert.equal(one.body, there.body);
	assert.equal(one.versions.length, 2);
	assert.deepEqual(one.versions.map((v) => wholeBody(one, v)).sort(), [here.body, a.body].sort());
	assert.equal(combineNotes(one, there), one, "joining again changes nothing");
});

test("a history from before this, with every photo whole, is packed at the next edit", () => {
	const old = card(`Now ${pic("A")}`, { versions: [2, 1].map((k) => ({ title: "", body: `V${k} ${pic("A")}`, savedAt: at(k) })) });
	const packed = packVersions(old.body, old.versions);
	assert.ok(packed.every((v) => !v.body.includes(photo("A"))));
	assert.deepEqual(packed.map((v) => wholeBody({ ...old, versions: packed }, v)), old.versions.map((v) => v.body));
	assert.equal(old.versions[0].body, `V2 ${pic("A")}`, "the old list isn't changed");
});

test("comparing two versions names a picture, never its letters", () => {
	assert.deepEqual(numberedPictures(`A ${pic("A")}`, `A ${pic("B")} ${pic("A")}`), ["A [picture-1]", "A [picture-2] [picture-1]"]);
});

test("trimming a note of photos makes no second copy, and gives the same text as before", () => {
	const body = `Words\n\n${pic("A")}`;
	assert.equal(trimMarkdown(body), body);
	assert.equal(trimMarkdown(`<br />\n\n${body}\n\n- \n\n<br />\n`), body);
	assert.equal(isEmptyMarkdown(body), false);
	assert.equal(parseImageNote(body), null);
	assert.equal(parseImageNote(`${pic("A")}\n\n<br />\n\n${pic("B")}\n\n- `).length, 2);
	assert.equal(parseImageNote(`${pic("A")}\n\n1 2 3`), null);
});

test("the editor reads a note's photos whole, in a list, a table, a heading and a code block", () => {
	const body = [`# Heading ${pic("A")}`, `- One\n  - ![alt words](${photo("B")} "A caption"){: .left width=40%}`, `| a | b |\n| --- | --- |\n| ${pic("C")} | x |`].join("\n\n");
	const srcs = (doc) => {
		const out = [];
		doc.descendants((node) => void (node.type.name === "image" && out.push(node.attrs.src)));
		return out;
	};
	assert.deepEqual(srcs(parseMarkdown(body)), ["A", "B", "C"].map(photo));
	assert.equal(serializeMarkdown(parseMarkdown(body)), serializeMarkdown(parseMarkdown(serializeMarkdown(parseMarkdown(body)))));
	assert.ok(serializeMarkdown(parseMarkdown(body)).includes(`(${photo("B")} "A caption"){: .left width=40%}`));
	const code = `${pic("A")}\n\n\`\`\`\n${photo("B")}\n\`\`\``;
	assert.equal(serializeMarkdown(parseMarkdown(code)), code);
});

test("a long card's answers are the same with its photos set aside", () => {
	const long = `data:image/png;base64,${"QUJD".repeat(20000)}`;
	assert.equal(normalizeTasks(`☐ a\n\n![](${long})`), `- [ ] a\n\n![](${long})`);
	const same = `- [ ] a\n\n![](${long})`;
	assert.equal(normalizeTasks(same), same);
	assert.equal(plainWords(`Hi **there** ![x](${long}) you`), "Hi there you");
	assert.equal(noteText({ body: `Hi\n\n![](${long})\n\nyou`, title: "T" }), "T\n\nHi\n\nyou");
	assert.equal(parseTableNote(`| a | b |\n| --- | --- |\n| ![](${long}) | x |`).rows[0][0].includes(long), true);
	const saved = card(`Hi ![](${long})`);
	assert.equal(findDuplicate([card("Hi you"), saved], { title: "", body: ` Hi  ![](${long}) ` }), saved);
	assert.equal(findDuplicate([saved], { title: "", body: `Hi ![](${long}) more` }), null);
	assert.equal(findDuplicate([card("Tea")], { title: "", body: "Tea " }).body, "Tea");
});
