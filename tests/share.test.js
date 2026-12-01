import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFace, IMAGE_MAX_CHARS, isArticleKind, SHARE_HOURS as SERVER_HOURS, SHARE_LIMIT as SERVER_LIMIT, validId } from "../api/_share-face.js";
import { canShareNote, changedSince, faceRev, pictureRefOf, SHARE_HOURS, SHARE_LIMIT, shareFace, timeLeft } from "../src/models/share.js";

const link = { id: "a", title: "A page", body: "my private thoughts", tags: ["secret"], article: { kind: "web", type: "article", url: "https://example.com/p", source: "Example", title: "A page", hook: "A line.", image: "https://example.com/c.jpg" } };

test("the app and the server agree on the limits", () => {
	assert.equal(SHARE_LIMIT, SERVER_LIMIT);
	assert.equal(SHARE_HOURS, SERVER_HOURS);
});

test("the face holds the card's face and none of its writing", () => {
	const f = shareFace(link, { from: "Kyle" });
	assert.equal(f.title, "A page");
	assert.equal(f.url, "https://example.com/p");
	assert.equal(f.kind, "article");
	const text = JSON.stringify(f);
	assert.ok(!text.includes("private thoughts"));
	assert.ok(!text.includes("secret"));
});

test("a note with no link shares only its title and picture", () => {
	const f = shareFace({ id: "n", title: "Hello", body: "long private text" }, {});
	assert.equal(f.url, "");
	assert.equal(f.hook, "");
	assert.ok(!JSON.stringify(f).includes("private text"));
});

test("a card with nothing to show can't be shared", () => {
	assert.equal(canShareNote({ id: "n", title: "", body: "just words" }), false);
	assert.equal(canShareNote({ id: "n", title: "", body: "![](https://example.com/a.png)" }), true);
	assert.equal(canShareNote(link), true);
});

test("the picture is the site's cover, then a file, then the first one in the text", () => {
	assert.equal(pictureRefOf(link), "https://example.com/c.jpg");
	assert.equal(pictureRefOf({ body: "x", attachments: [{ id: "f1", kind: "image" }] }), "file:f1");
	assert.equal(pictureRefOf({ body: "see ![a](https://example.com/z.png) here" }), "https://example.com/z.png");
	assert.equal(pictureRefOf({ body: "none" }), "");
});

test("editing only the writing doesn't count as a change; the face does", () => {
	const share = { rev: faceRev(link) };
	assert.equal(changedSince(share, { ...link, body: "something else", tags: ["new"] }), false);
	assert.equal(changedSince(share, { ...link, title: "A new title" }), true);
	assert.equal(changedSince(share, { ...link, article: { ...link.article, image: "https://example.com/d.jpg" } }), true);
});

test("time left counts down and stops at zero", () => {
	const now = 1_000_000;
	assert.equal(timeLeft(now + (23 * 3600 + 59 * 60 + 2) * 1000, now).clock, "23h 59m 02s");
	assert.equal(timeLeft(now + (5 * 3600 + 12 * 60) * 1000, now).text, "5h 12m");
	assert.equal(timeLeft(now + 30_000, now).text, "less than a minute");
	const over = timeLeft(now - 5000, now);
	assert.equal(over.total, 0);
	assert.equal(over.over, true);
});

test("the server keeps only what a face may hold", () => {
	const f = cleanFace({ kind: "Article", title: "  T  ", url: "javascript:alert(1)", hook: "h", from: "K", body: "private", tags: ["x"], image: "data:image/svg+xml;base64,AAAA", imageUrl: "http://x.test/a.jpg" });
	assert.equal(f.title, "T");
	assert.equal(f.url, "");
	assert.equal(f.image, "");
	assert.equal(f.imageUrl, "");
	assert.equal(f.kind, "article");
	assert.ok(!("body" in f) && !("tags" in f));
	assert.equal(cleanFace({ title: "", url: "ftp://x" }), null);
	assert.equal(cleanFace(null), null);
});

test("the server takes a small webp picture and refuses a huge one", () => {
	const ok = `data:image/webp;base64,${"A".repeat(100)}`;
	assert.equal(cleanFace({ title: "T", image: ok }).image, ok);
	const big = `data:image/webp;base64,${"A".repeat(IMAGE_MAX_CHARS)}`;
	assert.equal(cleanFace({ title: "T", image: big }).image, "");
});

test("link ids are 22 url-safe characters, and only articles open at the source", () => {
	assert.equal(validId("abcdefghijklmnopqrstuv"), true);
	assert.equal(validId("short"), false);
	assert.equal(validId("../../etc/passwd/xxxxxx"), false);
	assert.equal(isArticleKind("article"), true);
	assert.equal(isArticleKind("wikipedia"), true);
	assert.equal(isArticleKind("image"), false);
});
