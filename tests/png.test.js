import assert from "node:assert/strict";
import { test } from "node:test";
import { gifFrames, isMoving, pngFile, pngName, pngSize, toPng, withOwnNames } from "../src/utils/png.js";

test("a downloaded picture's name ends in .png", () => {
	assert.equal(pngName("photo.jpg"), "photo.png");
	assert.equal(pngName("Trip to Cebu.webp"), "Trip to Cebu.png");
	assert.equal(pngName("logo.svg"), "logo.png");
	assert.equal(pngName("scan.png"), "scan.png");
	assert.equal(pngName("v1.2 notes"), "v1.2 notes.png");
	assert.equal(pngName(""), "image.png");
	assert.equal(pngName(".jpeg"), "image.png");
});

test("a picture keeps its size unless it passes the phone's canvas limit", () => {
	assert.deepEqual(pngSize(4032, 3024), { width: 4032, height: 3024 });
	const big = pngSize(8000, 6000);
	assert.ok(big.width * big.height <= 16_000_000);
	assert.ok(Math.abs(big.width / big.height - 8000 / 6000) < 0.01);
	assert.deepEqual(pngSize(0, 0), { width: 1024, height: 1024 });
});

test("a PNG is kept as it is, and given its type when it came without one", async () => {
	const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
	const typed = new Blob([bytes], { type: "image/png" });
	assert.equal(await toPng(typed), typed);
	const untyped = await toPng(new Blob([bytes]));
	assert.equal(untyped.type, "image/png");
	assert.equal(untyped.size, bytes.length);
});

test("two pictures that become the same PNG name don't overwrite each other", () => {
	const names = withOwnNames([{ name: "photo.png" }, { name: "Photo.png" }, { name: "other.png" }, { name: "photo.png" }]).map((f) => f.name);
	assert.deepEqual(names, ["photo.png", "Photo (2).png", "other.png", "photo (3).png"]);
});

// A 1×1 GIF: header, screen, a 2-color table, then frames, then the end.
const gif = (frames) => {
	const frame = [0x21, 0xf9, 0x04, 0, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0];
	return new Uint8Array([...Buffer.from("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, ...Array(frames).fill(frame).flat(), 0x3b]);
};

test("a GIF moves only when it has more than one frame", () => {
	assert.equal(gifFrames(gif(1)), 1);
	assert.equal(gifFrames(gif(3)), 2);
	assert.equal(isMoving(gif(1)), false);
	assert.equal(isMoving(gif(2)), true);
});

test("an animated WebP or AVIF moves; a still WebP doesn't", () => {
	const webp = (flags) => new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8X"), 10, 0, 0, 0, flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
	assert.equal(isMoving(webp(2)), true);
	assert.equal(isMoving(webp(0)), false);
	assert.equal(isMoving(new Uint8Array([0, 0, 0, 0, ...Buffer.from("ftypavis")])), true);
	assert.equal(isMoving(new Uint8Array([0, 0, 0, 0, ...Buffer.from("ftypavif")])), false);
});

test("a moving picture downloads as it came, with its own name", async () => {
	const blob = new Blob([gif(2)], { type: "image/gif" });
	const out = await pngFile(blob, "dance.gif", () => assert.fail("no PNG was tried"));
	assert.equal(out.blob, blob);
	assert.equal(out.name, "dance.gif");
});
