// Looking a song's lyrics up: the readings of an untidy title tried, and the
// Google search offered when none are found. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findLyrics, isTimed, lineAt, lrcTime, lyricsQueries, lyricsSearchUrl, readTime, tidyTitle, timedLines, toLrc } from "../src/services/lyrics.js";

test("titles lose what video sites add", () => {
	assert.equal(tidyTitle("Bohemian Rhapsody (Official Video Remastered)"), "Bohemian Rhapsody");
	assert.equal(tidyTitle("Lost (JJD Remix) | NCS Release"), "Lost (JJD Remix)");
	assert.equal(tidyTitle("Song [Lyrics] ft. Someone"), "Song");
});

test("an 'Artist - Song' title asks for that artist first", () => {
	const q = lyricsQueries("Daughter - Medicine (Sound Remedy Remix)", "SOUND REMEDY");
	assert.deepEqual(q[0], { track: "Medicine (Sound Remedy Remix)", artist: "Daughter" });
	assert.deepEqual(q[1], { track: "Medicine", artist: "Daughter" });
	assert.ok(q.some((x) => x.artist === "SOUND REMEDY"));
	assert.ok(q.some((x) => x.q));
});

test("a YouTube 'Topic' channel is the artist", () => {
	assert.deepEqual(lyricsQueries("Bohemian Rhapsody", "Queen - Topic")[0], { track: "Bohemian Rhapsody", artist: "Queen" });
});

test("an album song with no artist is asked for with its album", () => {
	const q = lyricsQueries("First Love", "", "First Love");
	assert.deepEqual(q[0], { track: "First Love", album: "First Love" });
	assert.ok(q.some((x) => x.q === "First Love First Love"));
	// Who it's by, when known, comes first and the album isn't needed.
	assert.ok(!lyricsQueries("First Love", "Utada", "First Love").some((x) => x.album));
	assert.equal(lyricsSearchUrl("First Love", "", "First Love"), "https://www.google.com/search?q=First%20Love%20First%20Love%20lyrics");
});

test("the Google search", () => {
	assert.equal(lyricsSearchUrl("Daughter - Medicine", "SOUND REMEDY"), "https://www.google.com/search?q=Daughter%20Medicine%20lyrics");
	assert.equal(lyricsSearchUrl("Bohemian Rhapsody (Official Video)", "Queen - Topic"), "https://www.google.com/search?q=Queen%20Bohemian%20Rhapsody%20lyrics");
});

test("timed lyrics become lines, each with its time", () => {
	const lrc = "[00:01.00] First\n[00:03.50]Second\n[00:05.00]\n[00:12.00] Third";
	assert.ok(isTimed(lrc));
	assert.ok(!isTimed("Just words\nno times"));
	assert.deepEqual(
		timedLines(lrc).map((l) => [l.start, l.text]),
		[
			[1, "First"],
			[3.5, "Second"],
			[12, "Third"],
		],
	);
});

test("the line being sung, and none in a pause", () => {
	const lines = timedLines("[00:01.00]a\n[00:03.50]b\n[00:05.00]\n[00:12.00]c");
	assert.equal(lineAt(lines, 0.5), -1); // before the first
	assert.equal(lineAt(lines, 2), 0);
	assert.equal(lineAt(lines, 4), 1);
	assert.equal(lineAt(lines, 8), -1); // the empty line: a pause
	assert.equal(lineAt(lines, 13), 2);
	assert.equal(lineAt(lines, 40), -1); // long after the last
});

test("timed lyrics are kept when LRCLIB has them", async () => {
	const real = globalThis.fetch;
	globalThis.fetch = async () => ({
		ok: true,
		json: async () => [
			{ id: 1, plainLyrics: "Untimed", syncedLyrics: null },
			{ id: 2, plainLyrics: "Timed\nwords", syncedLyrics: "[00:01.00]Timed\r\n[00:02.00]words" },
		],
	});
	try {
		const found = await findLyrics("Song", "Artist");
		assert.equal(found.text, "Timed\nwords");
		assert.equal(found.synced, "[00:01.00]Timed\n[00:02.00]words");
	} finally {
		globalThis.fetch = real;
	}
});

test("the other readings are tried for timed lyrics before untimed ones are kept", async () => {
	const real = globalThis.fetch;
	const asked = [];
	globalThis.fetch = async (url) => {
		asked.push(url);
		// The first reading finds them untimed; a later one, timed.
		const timed = asked.length > 1;
		return { ok: true, json: async () => [{ id: asked.length, plainLyrics: "Words", syncedLyrics: timed ? "[00:01.00]Words" : null }] };
	};
	try {
		const found = await findLyrics("Daughter - Medicine", "SOUND REMEDY");
		assert.equal(found.synced, "[00:01.00]Words");
		assert.ok(asked.length > 1);
	} finally {
		globalThis.fetch = real;
	}
});

test("untimed lyrics are still kept when no reading finds them timed", async () => {
	const real = globalThis.fetch;
	globalThis.fetch = async () => ({ ok: true, json: async () => [{ id: 1, plainLyrics: "Only words", syncedLyrics: null }] });
	try {
		const found = await findLyrics("Song", "Artist");
		assert.equal(found.text, "Only words");
		assert.equal(found.synced, "");
	} finally {
		globalThis.fetch = real;
	}
});

test("times written and read the way LRC and the user write them", () => {
	assert.equal(lrcTime(62.345), "01:02.35");
	assert.equal(lrcTime(0), "00:00.00");
	assert.equal(readTime("1:02.35"), 62.35);
	assert.equal(readTime("1:02"), 62);
	assert.equal(readTime("62.4"), 62.4);
	assert.ok(Number.isNaN(readTime("1:75")));
	assert.ok(Number.isNaN(readTime("soon")));
});

test("lines timed by hand become timed lyrics that read back the same", () => {
	const lrc = toLrc([
		{ start: 3, text: "Second" },
		{ start: 1.5, text: "First" },
	]);
	assert.equal(lrc, "[00:01.50]First\n[00:03.00]Second");
	assert.deepEqual(
		timedLines(lrc).map((l) => [l.start, l.text]),
		[
			[1.5, "First"],
			[3, "Second"],
		],
	);
});
