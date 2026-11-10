import assert from "node:assert/strict";
import { test } from "node:test";
import { DATA_IMAGE_RE } from "../src/models/note.js";
import { withoutDataImages } from "../src/utils/data-images.js";
import { searchNotes } from "../src/models/search.js";

test("search removes the same pasted pictures, including titles and malformed links", () => {
	const cases = [
		"plain text, no picture",
		"![remote](https://example.com/picture.png)",
		"before ![alt](data:image/png;base64,ABCD) after",
		'![alt](data:image/svg+xml,%3Csvg%3E "a title (with parentheses)") after',
		'![alt](data:image/png;base64,ABCD\n "title") ![next](data:image/webp;base64,EFGH)',
		"![outer ![inner](data:image/png;base64,ABCD)",
		"![bad](data:image/) ![ok](data:image/png;base64,ABCD)",
		"![bad](data:image/png;bad url) ![ok](data:image/png;base64,ABCD)",
		'![bad](data:image/png;base64,ABCD "unclosed) ![ok](data:image/png;base64,EFGH)',
		"![unclosed](data:image/png;base64,ABCD",
	];
	for (const body of cases) assert.equal(withoutDataImages(body), body.replace(DATA_IMAGE_RE, " "), body);
});

test("megabytes of pasted pixels stay out of exact and fuzzy search", () => {
	const pixels = "ABCDencodedpixels0123+/=".repeat(270000);
	const body = `garden ![alt](data:image/webp;base64,${pixels}) family`;
	assert.equal(withoutDataImages(body), "garden   family");
	const notes = [{ id: "picture", body, dayKey: "2026-11-10" }];
	assert.equal(searchNotes(notes, "garden family").length, 1);
	assert.equal(searchNotes(notes, "gardden").length, 1);
	assert.equal(searchNotes(notes, "encodedpixels").length, 0);
});
