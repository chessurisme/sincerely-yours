import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { withRealType } from "../src/services/attachments.js";

function sender(blob) {
	const source = readFileSync(new URL("../extension/send.js", import.meta.url), "utf8").replace(/\nrun\(\)\.catch\([^\n]+\);\s*$/, "\nglobalThis.downloadMedia = download;");
	const context = vm.createContext({ document: { getElementById: () => ({}) }, Blob, File, Uint8Array, fetch: async () => ({ ok: true, blob: async () => blob }) });
	vm.runInContext(source, context);
	return context.downloadMedia;
}

test("extension keeps GIF bytes and gives them a GIF name even when the CDN says JPEG", async () => {
	const blob = new Blob(["GIF89a", new Uint8Array([1, 2, 3, 4, 5])], { type: "image/jpeg" });
	const file = await sender(blob)("https://example.com/post.jpg", "slide");
	assert.equal(file.type, "image/gif");
	assert.equal(file.name, "slide.gif");
	assert.deepEqual(await file.arrayBuffer(), await blob.arrayBuffer());
	const legacy = await withRealType(new File([blob], "legacy.jpg", { type: "image/jpeg" }));
	assert.equal(legacy.type, "image/gif");
	assert.equal(legacy.name, "legacy.gif");
	assert.deepEqual(await legacy.arrayBuffer(), await blob.arrayBuffer());
});

test("extension keeps looping MP4 slides as video instead of a JPEG", async () => {
	const blob = new Blob([new Uint8Array([0, 0, 0, 24]), "ftypisom", new Uint8Array([1, 2, 3])], { type: "application/octet-stream" });
	const file = await sender(blob)("https://example.com/loop", "slide");
	assert.equal(file.type, "video/mp4");
	assert.equal(file.name, "slide.mp4");
	assert.deepEqual(await file.arrayBuffer(), await blob.arrayBuffer());
	assert.equal(await sender(new Blob(["<html>error</html>"], { type: "text/html" }))("https://example.com/error", "slide"), null);
});

test("Instagram chooses the original video in carousel order, not its poster", async () => {
	const picture = { media_type: 1, image_versions2: { candidates: [{ url: "https://example.com/photo.gif", width: 640, height: 480 }] } };
	const video = { media_type: 2, image_versions2: { candidates: [{ url: "https://example.com/poster.jpg" }] }, video_versions: [{ url: "https://example.com/small.mp4", width: 320, height: 200 }, { url: "https://example.com/original.mp4", width: 1280, height: 720 }] };
	const context = vm.createContext({ URL, location: { href: "https://www.instagram.com/p/ABC/", hostname: "www.instagram.com", pathname: "/p/ABC/" }, fetch: async () => ({ ok: true, json: async () => ({ items: [{ media_type: 8, code: "ABC", carousel_media: [picture, video] }] }) }) });
	vm.runInContext(readFileSync(new URL("../extension/sites.js", import.meta.url), "utf8"), context);
	const post = await context.SYSites.instagram.read("ABC");
	assert.equal(post.media[0].url, "https://example.com/photo.gif");
	assert.equal(post.media[1].url, "https://example.com/original.mp4");
	assert.equal(post.media[1].kind, "video");
});
