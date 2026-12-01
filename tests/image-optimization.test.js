import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { imageInfo } from "../src/utils/image-info.js";
import { CANVAS_IMAGE_CHARS, fitImage, IMAGE_PROFILES } from "../src/config/images.js";
import { optimizedImage, cachedImage, MAX_IMAGE_SOURCE_BYTES } from "../api/_api-images.js";
import { photoFixture } from "./image-fixture.js";

test("image headers identify size, orientation and animation before decoding", async () => {
	const png = await sharp({ create: { width: 83, height: 41, channels: 4, background: "transparent" } }).png().toBuffer();
	assert.deepEqual(imageInfo(png), { type: "image/png", width: 83, height: 41, animated: false });
	assert.equal(imageInfo(png.subarray(0, 33)).animated, null, "an incomplete header cannot prove a PNG is static");
	const animation = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(12), png.subarray(33)]);
	assert.equal(imageInfo(animation).animated, true);
	const jpeg = await sharp(png).jpeg().withMetadata({ orientation: 6 }).toBuffer();
	assert.equal(imageInfo(jpeg).width, 41);
	assert.equal(imageInfo(jpeg).height, 83);
	for (const lossless of [false, true]) {
		const webp = await sharp(png).webp({ lossless }).toBuffer();
		assert.equal(imageInfo(webp).width, 83);
		assert.equal(imageInfo(webp).height, 41);
		assert.equal(imageInfo(webp).animated, false);
	}
	const gif = await sharp(png).gif().toBuffer();
	assert.equal(imageInfo(gif).animated, true);
	for (let length = 0; length < 40; length++) assert.doesNotThrow(() => imageInfo(png.subarray(0, length)));
	assert.deepEqual(imageInfo(Buffer.alloc(32)), {});
});

test("image budgets fit base64, never enlarge, and preserve aspect ratios", () => {
	assert.ok(4 * Math.ceil(IMAGE_PROFILES.canvas.maxBytes / 3) + 64 < CANVAS_IMAGE_CHARS);
	assert.deepEqual(fitImage(6000, 4000, 2560), { width: 2560, height: 1707 });
	assert.deepEqual(fitImage(100, 50, 2560), { width: 100, height: 50 });
});

test("sharing a large photo makes a bounded copy while the original stays intact", async () => {
	const original = await photoFixture();
	assert.ok(original.length > 4 * 1024 * 1024);
	const before = Buffer.from(original);
	const copy = await optimizedImage(original, "image/png");
	assert.equal(copy.optimized, true);
	assert.ok(copy.bytes.length <= IMAGE_PROFILES.share.maxBytes);
	assert.ok(copy.bytes.length < original.length / 3);
	const meta = await sharp(copy.bytes).metadata();
	assert.equal(meta.width, 2560);
	assert.equal(meta.height, 1737);
	const reference = await sharp(original).resize(meta.width, meta.height).raw().toBuffer();
	const decoded = await sharp(copy.bytes).removeAlpha().raw().toBuffer();
	let error = 0;
	for (let i = 0; i < reference.length; i++) error += (reference[i] - decoded[i]) ** 2;
	assert.ok(10 * Math.log10(255 ** 2 / (error / reference.length)) > 31, "fine-grained photo retains high visual fidelity at its display size");
	assert.deepEqual(original, before);
	assert.equal(cachedImage(copy.key).bytes, copy.bytes);
	assert.equal((await optimizedImage(original, "image/png")).bytes, copy.bytes);
	const again = await optimizedImage(copy.bytes, copy.type);
	assert.deepEqual(again.bytes, copy.bytes, "an already prepared copy avoids another lossy encode");
});

test("flat PNGs keep exact pixels and transparency, and animations keep their bytes", async () => {
	const png = await sharp({ create: { width: 700, height: 450, channels: 4, background: "#239c7780" } }).png({ compressionLevel: 0 }).toBuffer();
	const copy = await optimizedImage(png, "image/png");
	assert.equal(copy.type, "image/png");
	assert.deepEqual(await sharp(copy.bytes).raw().toBuffer(), await sharp(png).raw().toBuffer());
	const gif = await sharp(png).gif().toBuffer();
	assert.equal((await optimizedImage(gif, "image/gif")).bytes, gif);
	const apng = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(12), png.subarray(33)]);
	assert.equal((await optimizedImage(apng, "image/png")).bytes, apng);
	const webp = Buffer.alloc(160_000);
	webp.write("RIFF", 0); webp.write("WEBPVP8X", 8); webp[20] = 2;
	assert.equal((await optimizedImage(webp, "image/webp")).bytes, webp);
});

test("small image files with large dimensions still resize, and rotated copies report their real shape", async () => {
	for (const type of ["jpeg", "avif"]) {
		let image = sharp({ create: { width: 3000, height: 1900, channels: 3, background: "#338899" } });
		image = type === "jpeg" ? image.jpeg().withMetadata({ orientation: 6 }) : image.avif();
		const source = await image.toBuffer();
		assert.ok(source.length < 150_000);
		const copy = await optimizedImage(source, `image/${type}`);
		const actual = await sharp(copy.bytes).metadata();
		assert.equal(copy.width, actual.width);
		assert.equal(copy.height, actual.height);
		assert.ok(Math.max(actual.width, actual.height) <= IMAGE_PROFILES.share.maxDimension);
		assert.equal(actual.width < actual.height, type === "jpeg");
	}
});

test("the API rejects excessive sources and invalid large pictures", async () => {
	await assert.rejects(optimizedImage(Buffer.alloc(MAX_IMAGE_SOURCE_BYTES + 1), "image/png"), /too large/);
	await assert.rejects(optimizedImage(Buffer.alloc(160_000), "image/png"));
});
