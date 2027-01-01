// What Send to AI reads of a canvas, a PDF and a long note
// (models/words-for-ai.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeElement, newDoc } from "../src/models/canvas.js";
import { canvasPictures, canvasWords, MAX_WORDS, wordsForAi } from "../src/models/words-for-ai.js";

const PNG = "data:image/png;base64,AAAA";

function board() {
	const doc = newDoc();
	const thing = (id, text) => makeElement("shape", { id, text });
	const line = (from, to, props = {}) => makeElement("arrow", { from: { id: from }, to: { id: to }, ...props });
	doc.pages[0].elements = [
		thing("a", "Abraham"), thing("b", "Isaac"), thing("c", "Sara\nwife"), thing("d", ""),
		line("a", "b", { label: "father of" }), line("c", "a", { endHead: false }), line("b", "c", { startHead: true, endHead: false }), line("a", "d"),
		makeElement("card", { noteId: "secret-card" }),
		makeElement("image", { src: PNG }), makeElement("image", { src: PNG }), makeElement("image"),
	];
	return doc;
}

test("a canvas gives its words and what its lines join, and nothing of the cards on it", () => {
	assert.equal(canvasWords(board()), "Abraham\nIsaac\nSara wife\nAbraham -> Isaac (father of)\nSara wife - Abraham\nSara wife -> Isaac");
});

test("a canvas with more pages names each one", () => {
	const doc = board();
	doc.pages.push({ id: "p2", name: "Later", elements: [makeElement("text", { text: "Jacob" })] }, { id: "p3", name: "Empty", elements: [] });
	assert.match(canvasWords(doc), /^Page 1:\nAbraham\n[\s\S]+\n\nLater:\nJacob$/);
});

test("a picture on a canvas is given once", () => {
	assert.deepEqual(canvasPictures(board()), [PNG]);
	assert.deepEqual(canvasPictures(undefined), []);
});

test("a kept PDF gives the text read from it", () => {
	assert.match(wordsForAi({ body: "", pdfText: { pages: [{ page: 1, markdown: "# The corn sheller" }] } }), /The corn sheller/);
});

test("a long note goes well past its start, up to the limit", () => {
	const text = wordsForAi({ body: `${"word ".repeat(1000)}the end` });
	assert.match(text, /the end$/);
	assert.equal(wordsForAi({ body: "word ".repeat(9000) }).length, MAX_WORDS);
});
