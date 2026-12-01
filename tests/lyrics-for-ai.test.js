// A music card's LRCLIB lyrics reach the AI's summary (models/lyrics-for-ai.js,
// api/summarize.js): only LRCLIB's, never the person's own, and only for music.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lyricsForAi, MAX_LYRICS, plainLyrics, summaryMissesLyrics } from "../src/models/lyrics-for-ai.js";
import { normalizeArticle } from "../src/models/note-schema.js";
import summarize from "../api/summarize.js";

// A song card with a summary; `article` fields are laid over its own.
const song = ({ article = {}, ...rest } = {}) => ({ id: "s1", title: "", body: "", ...rest, article: { type: "music", title: "Blue Hours", summary: "A song.", ...article } });

test("lyrics for the AI: timing marks and tag lines are taken off", () => {
	assert.equal(plainLyrics("[ar: Someone]\n[00:12.34]Hold the light\n[00:15.00]\n\n\n[00:20.1]Let it go"), "Hold the light\n\nLet it go");
});

test("lyrics for the AI: only LRCLIB's go, a song's and an album's songs", () => {
	assert.equal(lyricsForAi(song({ lyrics: "Hold the light", lyricsFrom: "LRCLIB" })), "Hold the light");
	assert.equal(lyricsForAi(song({ lyrics: "My own words" })), "", "lyrics the person wrote stay on the device");
	const album = { article: { type: "album", music: { tracks: [{ title: "One", lyrics: "[00:01.00]First words", lyricsFrom: "LRCLIB" }, { title: "Two", lyrics: "Typed by hand" }, { title: "Three", lyrics: "Third words", lyricsFrom: "LRCLIB" }] } } };
	assert.equal(lyricsForAi(album), "One:\nFirst words\n\nThree:\nThird words");
	assert.equal(lyricsForAi({ lyrics: "x", lyricsFrom: "LRCLIB", article: { type: "article" } }), "", "only music cards");
	assert.equal(lyricsForAi(song({ lyrics: "la ".repeat(5000), lyricsFrom: "LRCLIB" })).length <= MAX_LYRICS, true);
});

test("lyrics for the AI: a summary written before the lyrics is missing them, once", () => {
	assert.equal(summaryMissesLyrics(song({ lyrics: "Hold the light", lyricsFrom: "LRCLIB" })), true);
	assert.equal(summaryMissesLyrics(song({ lyrics: "Hold the light", lyricsFrom: "LRCLIB", article: { lyricsRead: true } })), false);
	assert.equal(summaryMissesLyrics(song({ lyrics: "My own", article: {} })), false);
	assert.equal(normalizeArticle({ kind: "web", type: "music", url: "https://x.test/s", title: "S", summary: "From the words.", lyricsRead: true }).lyricsRead, true, "kept on the card");
	assert.equal(normalizeArticle({ kind: "web", type: "music", url: "https://x.test/s", title: "S", lyricsRead: true }).lyricsRead, undefined, "only with a summary");
});

const ORIGIN = "http://localhost:8080";
let ip = 50;
const req = (body) => ({ method: "POST", headers: { origin: ORIGIN, "x-forwarded-for": `10.0.1.${++ip}` }, body });
function res() {
	const r = { code: 0, body: null, headers: {} };
	r.setHeader = (k, v) => (r.headers[k] = v);
	r.status = (c) => ((r.code = c), r);
	r.json = (b) => ((r.body = b), r);
	return r;
}
function fakeGemini(answer) {
	const asked = [];
	globalThis.fetch = async (url, opts) => {
		asked.push(JSON.stringify(JSON.parse(opts.body)));
		return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
	};
	return asked;
}
const answer = { title: "Blue Hours", summary: "A quiet song about letting go.", plot: "", hook: "", fiction: false, tags: ["indie"], vibe: ["wistful"], emotions: ["wistful"], metadata: [], words: "" };

test("summarize reads a song's lyrics, for its feeling, and never quotes them", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini(answer);
	const r = res();
	await summarize(req({ type: "music", title: "Blue Hours", lyrics: "Hold the light until it fades" }), r);
	assert.equal(r.code, 200);
	assert.match(asked[0], /Lyrics:\\nHold the light until it fades/);
	assert.match(asked[0], /exact feeling it carries/);
	assert.match(asked[0], /Never quote or repeat the lyrics/);
	assert.match(asked[0], /vibe and emotions come from what the lyrics feel like/);
});

test("summarize sends lyrics only for music", async () => {
	process.env.GEMINI_API_KEY = "test";
	const asked = fakeGemini(answer);
	await summarize(req({ type: "article", title: "A page", text: "Words.", lyrics: "Not for an article" }), res());
	assert.doesNotMatch(asked[0], /Not for an article/);
	// A song with only its lyrics is enough to summarize.
	const r = res();
	fakeGemini(answer);
	await summarize(req({ type: "album", lyrics: "One:\nFirst words" }), r);
	assert.equal(r.code, 200);
});
