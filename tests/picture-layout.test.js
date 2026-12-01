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

import { cleanWidth, readMark } from "../src/models/picture-layout.js";

test("picture size: a width alone or with a layout saves as it was, in a callout too", () => {
	for (const md of ["![](https://x.test/a.png){: width=40%}", "![](https://x.test/a.png){: .right width=30%} words", "> [!info]\n> ![](https://x.test/a.png){: .left width=55%} beside"]) {
		assert.equal(serializeMarkdown(parseMarkdown(md)), md, md);
	}
	const doc = parseMarkdown("![](a.png){: .left width=25%}");
	let attrs = null;
	doc.descendants((n) => {
		if (n.type.name === "image") attrs = n.attrs;
	});
	assert.equal(attrs.layout, "left");
	assert.equal(attrs.width, 25);
	assert.equal(layoutMark("", 140), "{: width=100%}", "never past the column");
	assert.equal(cleanWidth(3), 10, "never smaller than a tenth");
	assert.equal(readMark("{: }"), null, "an empty mark is no mark");
	assert.equal(noteText({ body: "Hi ![](data:image/png;base64,AAAA){: .right width=30%} there", title: "" }), "Hi  there");
});

import { portablePictures } from "../src/models/picture-layout.js";

test("markdown for other apps: a laid-out picture is an <img> with align and width", () => {
	assert.equal(portablePictures("Words ![cat](https://x.test/a.png){: .left width=40%} more"), 'Words <img src="https://x.test/a.png" alt="cat" align="left" width="40%"> more');
	assert.equal(portablePictures("![](a.png){: .right}"), '<img src="a.png" alt="" align="right" width="45%">', "a side picture with no width takes the app's 45%");
	assert.equal(portablePictures("![](a.png){: .full}"), '<img src="a.png" alt="" width="100%">');
	assert.equal(portablePictures("![](a.png){: width=30%}"), '<img src="a.png" alt="" width="30%">');
	assert.equal(portablePictures('![a \\[b\\]](a.png "Say \\"hi\\""){: .left}'), '<img src="a.png" alt="a [b]" title="Say &quot;hi&quot;" align="left" width="45%">', "escapes are read, quotes are made safe");
	assert.equal(portablePictures("![](a\\(1\\).png){: .left}"), '<img src="a(1).png" alt="" align="left" width="45%">');
});

test("markdown for other apps: plain pictures, other marks and code stay as written", () => {
	assert.equal(portablePictures("![](a.png) and text"), "![](a.png) and text");
	assert.equal(portablePictures("| a |\n| - |\n{: .wide}"), "| a |\n| - |\n{: .wide}");
	const code = "```md\n![](a.png){: .left}\n```";
	assert.equal(portablePictures(`${code}\n\n![](b.png){: .left}`), `${code}\n\n<img src="b.png" alt="" align="left" width="45%">`);
	assert.equal(portablePictures(""), "");
});

test("markdown for other apps: what the editor saves comes out as an <img>", () => {
	const md = serializeMarkdown(parseMarkdown("Before ![x](https://x.test/a_b.png){: .right width=35%} after"));
	assert.match(portablePictures(md), /<img src="https:\/\/x\.test\/a_b\.png" alt="x" align="right" width="35%">/);
});
