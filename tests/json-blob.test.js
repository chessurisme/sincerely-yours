import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonBlob } from "../src/utils/json-blob.js";

test("makes exactly the same JSON as JSON.stringify", async () => {
	const big = "ü✨ \"quote\" \\ ".repeat(20000);
	const data = {
		app: "sy",
		version: 3,
		name: "",
		notes: Array.from({ length: 120 }, (_, i) => ({ id: `n${i}`, body: i % 7 ? `note ${i}` : big, tags: [i, null], gone: undefined })),
		boxes: [],
		deleted: { a: "2026-11-01T00:00:00.000Z" },
		trash: [{ trashedAt: "x", note: { id: "t" } }, undefined],
		skipped: undefined,
		usage: null,
	};
	const text = await (await jsonBlob(data)).text();
	assert.equal(text, JSON.stringify(data));
	assert.deepEqual(JSON.parse(text).notes.length, 120);
});

test("an empty object", async () => {
	assert.equal(await (await jsonBlob({})).text(), "{}");
});
