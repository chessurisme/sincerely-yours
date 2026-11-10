// The names small copies of card pictures are kept under (services/card-thumbs.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyPath, thumbKey } from "../src/services/card-thumbs.js";

test("a picture's copy is named from the picture, without reading all of it", () => {
	const a = `data:image/webp;base64,${"AbCd".repeat(60000)}`;
	const b = `${a.slice(0, -10)}ZZZZZZZZZZ`;
	assert.equal(thumbKey(a), thumbKey(a), "the same picture, the same name");
	assert.notEqual(thumbKey(a), thumbKey(b), "a different ending, a different name");
	assert.notEqual(thumbKey(a), thumbKey(a + "A"), "a different length, a different name");
	assert.match(thumbKey(a), /^[0-9a-z]+-[0-9a-z]+$/);
});

test("a copy's size is part of where it's kept", () => {
	assert.equal(copyPath("k1", [800, 600]), "/__card-thumbs/k1/800x600");
	assert.equal(copyPath("k1", [0, 0]), "/__card-thumbs/k1/0x0");
});
