// A picture's caption in place of its file name (models/captions.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { captionKey, captionOf, mergeCaptions, normalizeCaptions, realWords, withAiCaptions, withOwnCaption } from "../src/models/captions.js";
import { keepWriting } from "../src/models/note-guard.js";
import { normalizeNotes } from "../src/models/note-schema.js";
import { searchNotes } from "../src/models/search.js";

const FILE = "file:p1";
const card = (extra = {}) => ({ id: "n1", title: "", body: "", tags: [], createdAt: "2026-12-20T00:00:00.000Z", updatedAt: "2026-12-20T00:00:00.000Z", dayKey: "2026-12-20", attachments: [{ id: "p1", name: "d195b5b3932c79ab9327625bcc54a773.jpg", type: "image/jpeg", size: 1, kind: "image" }], ...extra });
const TOUCAN = "A toco toucan stares ahead, window panes reflected in its blue-ringed eye.";

test("a file's name is never a caption; words are", () => {
	for (const name of ["d195b5b3932c79ab9327625bcc54a773.jpg", "My toucan.JPG", "IMG_2031", "Screenshot_20261224-015607.png", "Screenshot 2026-12-24 01:56", "image", "Picture", "image (3)", "d195b5b3932c79ab9327625bcc54a773", "", null]) assert.equal(realWords(name), "", String(name));
	for (const words of [TOUCAN, "Toucan", "The view from room 12", "Photo of my cat"]) assert.equal(realWords(words), words);
});

test("each picture has its own key, short for a pasted one", () => {
	const long = `data:image/png;base64,${"A".repeat(400000)}`;
	assert.equal(captionKey(FILE), FILE);
	assert.ok(captionKey(long).length < 40);
	assert.notEqual(captionKey(long), captionKey(`${long.slice(0, -1)}B`));
	assert.notEqual(captionKey("https://a.co/1.jpg"), captionKey("https://a.co/2.jpg"));
	for (const src of [FILE, long, "https://a.co/1.jpg"]) assert.ok(normalizeCaptions({ [captionKey(src)]: { text: "x" } }), src.slice(0, 20));
});

test("the AI never writes over the person's words, nor over a caption taken off", () => {
	const ai = withAiCaptions(card(), { [FILE]: TOUCAN });
	assert.equal(captionOf(ai, FILE).text, TOUCAN);
	const mine = withOwnCaption(ai, FILE, "  Our toucan,\n Rio ");
	assert.deepEqual(captionOf(mine, FILE), { text: "Our toucan, Rio", byHand: true });
	assert.equal(captionOf(withAiCaptions(mine, { [FILE]: TOUCAN }), FILE).text, "Our toucan, Rio");
	const off = withOwnCaption(ai, FILE, "");
	assert.equal(captionOf(withAiCaptions(off, { [FILE]: TOUCAN }), FILE).text, "");
});

test("captions pass the check on synced cards, and bad ones don't", () => {
	const captions = { [FILE]: { text: TOUCAN }, "<b>": { text: "x" }, "file:p2": { text: 5 }, "file:p3": { text: "", byHand: true } };
	assert.deepEqual(normalizeNotes([card({ captions })])[0].captions, { [FILE]: { text: TOUCAN }, "file:p3": { text: "", byHand: true } });
	assert.equal(normalizeNotes([card({ captions: "x" })])[0].captions, undefined);
});

test("a sync keeps a caption only one copy has, and the person's over the AI's", () => {
	const mine = { [FILE]: { text: TOUCAN } };
	assert.equal(mergeCaptions(mine, mine), mine);
	assert.equal(mergeCaptions(undefined, undefined), undefined);
	const own = { [FILE]: { text: "Ours", byHand: true } };
	assert.deepEqual(mergeCaptions(mine, own), own);
	assert.equal(mergeCaptions(own, mine), own);
	const merged = keepWriting(card({ updatedAt: "2026-12-21T00:00:00.000Z" }), card({ captions: mine }));
	assert.deepEqual(merged.captions, mine);
	assert.ok(merged.updatedAt > "2026-12-21T00:00:00.000Z");
});

test("a search finds a card by its caption, not by one whose picture is gone", () => {
	const notes = [card({ captions: { [FILE]: { text: TOUCAN } } }), card({ id: "n2", attachments: [], captions: { [FILE]: { text: TOUCAN } } })];
	assert.deepEqual(searchNotes(notes, "toucan").map((n) => n.id), ["n1"]);
});
