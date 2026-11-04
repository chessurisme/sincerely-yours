import assert from "node:assert/strict";
import { test } from "node:test";
import { typeNamed, TYPE_LABEL } from "../src/models/card-types.js";
import { platformOfType, plainToMarkdown, SOCIAL, SOCIAL_TYPES, socialArticle, socialPostOf, socialTitle } from "../src/models/social.js";

const card = (over = {}) => ({ from: "social", platform: "bluesky", url: "https://bsky.app/profile/jay.bsky.team/post/3abc", author: "Jay", handle: "jay.bsky.team", text: "Hello there\nsecond line #hi", publishedAt: "2026-11-01T10:00:00Z", video: false, roles: ["picture", "picture"], ...over });

test("every site has a card type, a name and a search word", () => {
	assert.equal(SOCIAL_TYPES.length, 9);
	for (const [id, site] of Object.entries(SOCIAL)) {
		assert.equal(site.type, `${id}-post`);
		assert.ok(TYPE_LABEL[site.type], site.type);
		assert.equal(platformOfType(site.type), id);
		assert.equal(typeNamed(site.type), site.type);
	}
	assert.equal(typeNamed("twitter"), "x-post");
	assert.equal(typeNamed("instagram"), "instagram-post");
	assert.equal(typeNamed("bsky"), "bluesky-post");
});

test("only a well-formed post from its own site is taken", () => {
	assert.equal(socialPostOf(card()).platform, "bluesky");
	assert.equal(socialPostOf(card({ from: "instagram" })), null);
	assert.equal(socialPostOf(card({ platform: "myspace" })), null);
	assert.equal(socialPostOf(card({ url: "https://evil.example/profile/x/post/1" })), null);
	assert.equal(socialPostOf(card({ url: "http://bsky.app/profile/x/post/1" })), null);
	assert.equal(socialPostOf(card({ url: "javascript:alert(1)" })), null);
	assert.equal(socialPostOf(card({ platform: "x", url: "https://twitter.com/jack/status/20" })).url, "https://twitter.com/jack/status/20");
	// Mastodon is any server.
	assert.equal(socialPostOf(card({ platform: "mastodon", url: "https://mastodon.social/@Gargron/1" })).platform, "mastodon");
	assert.equal(socialPostOf(card({ handle: "@<b>jay</b>" })).handle, "bjayb");
	assert.equal(socialPostOf(card({ publishedAt: "soon" })).publishedAt, "");
});

test("a post's words stay as they are, as markdown", () => {
	assert.equal(plainToMarkdown("one *two*\nthree\n\n# four"), "one \\*two\\*\\\nthree\n\n\\# four");
	assert.equal(socialTitle(socialPostOf(card())), "Hello there");
	assert.equal(socialTitle(socialPostOf(card({ text: "#only #tags" }))), "@jay.bsky.team on Bluesky");
	assert.equal(socialTitle(socialPostOf(card({ text: "", handle: "", author: "" }))), "Bluesky post");
});

test("pictures and a video's thumbnail become the card's files", () => {
	const metas = [
		{ id: "a", kind: "image", w: 10, h: 20 },
		{ id: "b", kind: "image", w: 30, h: 30 },
	];
	const a = socialArticle(socialPostOf(card()), metas, "2026-11-04T00:00:00Z");
	assert.equal(a.type, "bluesky-post");
	assert.equal(a.kind, "bluesky-post");
	assert.equal(a.source, "Bluesky");
	assert.deepEqual(a.post.images.map((x) => x.fileId), ["a", "b"]);
	assert.equal(a.post.video, undefined);

	const v = socialArticle(socialPostOf(card({ platform: "tiktok", url: "https://www.tiktok.com/@a/video/1", video: true, roles: ["thumbnail"] })), [metas[0]], "2026-11-04T00:00:00Z");
	assert.deepEqual(v.post.video, { fileId: "a", width: 10, height: 20 });
	assert.deepEqual(v.post.images, []);
});
