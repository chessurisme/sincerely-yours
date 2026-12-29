import test from "node:test";
import assert from "node:assert/strict";
import { EDITOR_TEXT_SIZES, editorTextSize, normalizeEditorTextSize, saveEditorTextSize } from "../src/models/editor-text-size.js";

test("the Notepad's text size is one of its sizes, or normal", () => {
	assert.ok(EDITOR_TEXT_SIZES.includes(100));
	assert.equal(normalizeEditorTextSize("140"), 140);
	for (const odd of [null, "", "big", 133, -1]) assert.equal(normalizeEditorTextSize(odd), 100);
});

test("the Notepad's text size is kept on the device", (t) => {
	const kept = new Map();
	globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
	t.after(() => delete globalThis.localStorage);
	assert.equal(editorTextSize(), 100);
	saveEditorTextSize(170);
	assert.equal(editorTextSize(), 170);
});
