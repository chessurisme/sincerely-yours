import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFace, IMAGE_MAX_CHARS, isArticleKind, SHARE_HOURS as SERVER_HOURS, SHARE_LIMIT as SERVER_LIMIT, TEXT_MAX_CHARS, validId } from "../api/_share-face.js";
import { renderText } from "../api/_share-text.js";
import { canShareNote, changedSince, faceRev, pictureRefOf, SHARE_HOURS, SHARE_LIMIT, SHARE_TEXT_MAX, shareFace, shareProblem, shareText, timeLeft } from "../src/models/share.js";

const link = { id: "a", title: "A page", body: "my private thoughts", tags: ["secret"], article: { kind: "web", type: "article", url: "https://example.com/p", source: "Example", title: "A page", hook: "A line.", image: "https://example.com/c.jpg" } };

test("the app and the server agree on the limits", () => {
	assert.equal(SHARE_LIMIT, SERVER_LIMIT);
	assert.equal(SHARE_HOURS, SERVER_HOURS);
	assert.equal(SHARE_TEXT_MAX, TEXT_MAX_CHARS);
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

test("a note with no link shares its title and words, and nothing else of it", () => {
	const f = shareFace({ id: "n", title: "Hello", body: "the words", tags: ["secret"], comments: [{ text: "a comment" }] }, {});
	assert.equal(f.url, "");
	assert.equal(f.hook, "");
	assert.equal(f.text, "the words");
	const sent = JSON.stringify(f);
	assert.ok(!sent.includes("secret") && !sent.includes("a comment"));
});

test("a card with nothing to show can't be shared", () => {
	assert.equal(canShareNote({ id: "n", title: "", body: "" }), false);
	assert.equal(canShareNote({ id: "n", title: "", body: "![](https://example.com/a.png)" }), true);
	assert.equal(canShareNote(link), true);
	assert.equal(shareProblem({ id: "n", title: "", body: "" }), "empty");
});

test("a note you wrote shares its words, so a note with only words can be shared", () => {
	const note = { id: "n", title: "", body: "Dear future me,\n\nbe kind." };
	assert.equal(canShareNote(note), true);
	assert.equal(shareFace(note).text, "Dear future me,\n\nbe kind.");
	assert.equal(shareProblem(note), "");
});

test("the words go without pictures, wikilinks or callout marks", () => {
	const text = shareText({ body: "Hello ![a](data:image/png;base64,AAAA){: .left width=40%} world\n\nSee [[Other note]] and [[3f2a9c1d|my link]].\n\n> [!info|blue] Heads up\n> still here" });
	assert.ok(!text.includes("data:image"));
	assert.ok(!text.includes("{:"));
	assert.ok(text.includes("See Other note and my link."));
	assert.ok(text.includes("> Heads up"));
	assert.ok(!text.includes("[!info"));
});

test("a card with a link behind it sends none of its own notes", () => {
	assert.equal(shareText(link), "");
	assert.equal(shareFace(link).text, "");
});

test("a note too long to share is stopped before anything is sent", () => {
	assert.equal(shareProblem({ id: "n", title: "T", body: "a".repeat(SHARE_TEXT_MAX) }), "");
	assert.equal(shareProblem({ id: "n", title: "T", body: "a".repeat(SHARE_TEXT_MAX + 1) }), "long");
});

test("changing a note's words counts as a change, a link card's own notes don't", () => {
	const note = { id: "n", title: "T", body: "one" };
	const share = { rev: faceRev(note) };
	assert.equal(changedSince(share, { ...note, body: "two" }), true);
	assert.equal(changedSince(share, { ...note, tags: ["x"] }), false);
});

test("the server keeps a note's words, with line breaks, and cuts a flood", () => {
	assert.equal(cleanFace({ title: "T", text: "  a\r\nb\u0000c  " }).text, "a\nbc");
	assert.equal(cleanFace({ text: "just words" }).text, "just words");
	assert.equal(cleanFace({ title: "T", text: "x".repeat(TEXT_MAX_CHARS + 50) }).text.length, TEXT_MAX_CHARS);
});

test("a note's words are drawn as text that can't run anything", () => {
	const html = renderText("# Hi\n\n<script>alert(1)</script> and **bold**\n\n[click](javascript:alert(1)) [ok](https://example.com/a)\n\n![pic](https://evil.example/x.png)");
	assert.ok(!html.includes("<script"));
	assert.ok(html.includes("&lt;script&gt;"));
	assert.ok(!html.includes("<img"));
	assert.ok(!/href="javascript:/i.test(html));
	assert.ok(html.includes("<strong>bold</strong>"));
	assert.ok(html.includes('href="https://example.com/a"') && html.includes('rel="noopener noreferrer nofollow"') && html.includes('target="_blank"'));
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
