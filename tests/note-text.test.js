import { test } from "node:test";
import assert from "node:assert/strict";
import { notePlainText } from "../src/models/note-text.js";

test("plain-text copies keep lists, links, Unicode and entities without a DOM", () => {
	const body = "## Title\n\n**Hello** [world](https://example.org) &copy; 日本語\n\n- [x] done\n- [ ] later";
	const text = notePlainText({ title: "Note", body });
	assert.match(text, /Hello world © 日本語/); assert.match(text, /\[x\] done/); assert.match(text, /\[ \] later/);
	assert.equal(text.startsWith("Note\n\nTitle"), true);
});

test("plain-text export never includes script or embedded image bytes", () => {
	const text = notePlainText({ body: '<script>privateScript()</script>\n\nSafe\n\n![](data:image/png;base64,AAAA)' });
	assert.equal(text, "Safe");
});
