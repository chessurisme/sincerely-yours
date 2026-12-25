// How long a video plays: read from its page, kept on its card, shown in About this card.
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeArticle } from "../src/models/note-schema.js";
import { lengthInPage } from "../src/services/link-cards/video-length.js";

test("a page's own words for its video's length", () => {
	assert.equal(lengthInPage('var x={"videoDetails":{"videoId":"dQw4w9WgXcQ","title":"A","lengthSeconds":"212","x":1}}'), 212);
	assert.equal(lengthInPage('<meta itemprop="duration" content="PT1H2M3S">'), 3723);
	assert.equal(lengthInPage('<meta property="og:video:duration" content="95">'), 95);
	assert.equal(lengthInPage('<script type="application/ld+json">{"@type":"VideoObject","duration":"PT8M9S"}</script>'), 489);
	assert.equal(lengthInPage('{"video":{"id":"67183353","height":1024,"duration":15,"ratio":"720p"}}'), 15);
	assert.equal(lengthInPage('{"lengthSeconds":"99"} a video beside it'), null);
	assert.equal(lengthInPage(""), null);
});

test("a YouTube card keeps its length through a backup", () => {
	const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
	const a = normalizeArticle({ kind: "youtube", url, videoId: "dQw4w9WgXcQ", title: "A", media: { duration: 212 } }, "2026-12-25T00:00:00.000Z");
	assert.equal(a.media.duration, 212);
});
