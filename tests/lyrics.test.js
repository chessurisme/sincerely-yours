// Looking a song's lyrics up: the readings of an untidy title tried, and the
// Google search offered when none are found. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lyricsQueries, lyricsSearchUrl, tidyTitle } from "../src/services/lyrics.js";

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

test("the Google search", () => {
	assert.equal(lyricsSearchUrl("Daughter - Medicine", "SOUND REMEDY"), "https://www.google.com/search?q=Daughter%20Medicine%20lyrics");
	assert.equal(lyricsSearchUrl("Bohemian Rhapsody (Official Video)", "Queen - Topic"), "https://www.google.com/search?q=Queen%20Bohemian%20Rhapsody%20lyrics");
});
