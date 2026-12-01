// A picture's layout (models/picture-layout.js): `{: .left}` after it, kept
// through the editor's save, and never left behind as words in plain text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkdown, serializeMarkdown } from "../src/models/markdown-schema.js";
import { layoutMark } from "../src/models/picture-layout.js";
import { noteText } from "../src/models/note.js";
import { withoutDataImages } from "../src/utils/data-images.js";
import { parseImageNote } from "../src/utils/markdown.js";

const layouts = (doc) => {
	const out = [];
	doc.descendants((n) => {
		if (n.type.name === "image") out.push(n.attrs.layout);
	});
	return out;
};

test("picture layout: full, left and right save as they were, in a callout too", () => {
	for (const md of ["![](https://x.test/a.png){: .full}", "![cat](https://x.test/a.png \"A cat\"){: .left} words", "> [!info]\n> ![](https://x.test/a.png){: .right} beside", "![](https://x.test/a.png)"]) {
		const doc = parseMarkdown(md);
		assert.equal(serializeMarkdown(doc), md, md);
	}
	assert.deepEqual(layouts(parseMarkdown("![](a.png){: .left}\n\n![](b.png){: .full}\n\n![](c.png)")), ["left", "full", ""]);
	assert.equal(layoutMark("left"), "{: .left}");
	assert.equal(layoutMark("sideways"), "", "only the three layouts");
});

test("picture layout: the mark goes with the picture in plain text", () => {
	const body = "Hi ![](data:image/png;base64,AAAA){: .left} there";
	assert.equal(noteText({ body, title: "" }), "Hi  there");
	assert.doesNotMatch(withoutDataImages(body), /\{:/);
	assert.ok(parseImageNote("![](data:image/png;base64,AAAA){: .full}"), "a note of one picture is still a picture card");
});
