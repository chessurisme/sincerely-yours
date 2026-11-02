import assert from "node:assert/strict";
import { test } from "node:test";
import { noteJsonToMarkdown, substackImage, substackNoteLinkOf } from "../src/services/link-cards/substack.js";

test("Substack Note links are notes; articles are not", () => {
	assert.deepEqual(substackNoteLinkOf("https://substack.com/@chessurisme/note/c-281746875?utm_source=notes-share-action&r=59su3u"), {
		kind: "substack-note",
		handle: "chessurisme",
		id: "281746875",
		url: "https://substack.com/@chessurisme/note/c-281746875?utm_source=notes-share-action&r=59su3u",
	});
	assert.equal(substackNoteLinkOf("https://substack.com/@xtinaashbaugh/note/c-245012891").id, "245012891");
	assert.equal(substackNoteLinkOf("https://substack.com/@mouthwashstudio1/note/c-255849752?r=59su3u&utm_source=notes-share-action&utm_medium=web").handle, "mouthwashstudio1");
	assert.equal(substackNoteLinkOf("https://substack.com/home/post/p-150647995"), null);
	assert.equal(substackNoteLinkOf("https://nervegna.substack.com/p/claude-code-for-designers-a-practical"), null);
});

test("a note's rich text becomes markdown", () => {
	const doc = {
		type: "doc",
		content: [
			{ type: "paragraph", content: [{ type: "text", text: "Five letters " }, { type: "text", text: "you'll never", marks: [{ type: "italic" }] }, { type: "text", text: " send" }] },
			{ type: "paragraph", content: [{ type: "text", text: "read", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }, { type: "hard_break" }, { type: "text", text: "*not bold*" }] },
			{ type: "bullet_list", content: [{ type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] },
		],
	};
	assert.equal(noteJsonToMarkdown(doc), "Five letters *you'll never* send\n\n[read](<https://example.com>)\\\n\\*not bold\\*\n\n- one");
});

test("pictures go through Substack's resizer once", () => {
	const src = "https://substack-post-media.s3.amazonaws.com/public/images/a.jpeg";
	assert.match(substackImage(src, 600), /^https:\/\/substackcdn\.com\/image\/fetch\/w_600,/);
	assert.equal(substackImage(substackImage(src)), substackImage(src));
	assert.equal(substackImage("http://x.com/a.jpg"), "");
});
