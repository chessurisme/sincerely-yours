// What the AI is given of an uploaded recording or video (models/hearing.js). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAMES, heardWords, lookTimes, MAX_SPOKEN, mediaFile, pickScenes, soundWindows, tidyCues, timedWords } from "../src/models/hearing.js";
import { autoParts } from "../src/models/ai-auto.js";
import { normalizeTranscript } from "../src/models/note-schema.js";

const AUDIO = { id: "a1", kind: "audio", name: "talk.mp3" };
const note = (more) => ({ id: "n", title: "", body: "", tags: [], attachments: [{ id: "p", kind: "image" }, AUDIO], ...more });

test("the card's own recording is found; never a link card's or a private card's", () => {
	assert.equal(mediaFile(note()), AUDIO);
	assert.equal(mediaFile(note({ tags: ["private"] })), null);
	assert.equal(mediaFile(note({ article: { type: "video" } })), null);
	assert.equal(mediaFile(note({ attachments: [] })), null);
});

test("a recording is never sent without the tap", () => {
	assert.deepEqual(autoParts(note(), ["media"]), []);
});

test("words heard are kept with the file they came from, and used again only for it", () => {
	const transcript = normalizeTranscript({ cues: [{ start: 0, end: 2, text: "Hi" }], from: "device", file: "a1", lang: "tl" });
	assert.equal(transcript.from, "device");
	assert.equal(heardWords(note({ transcript })).length, 1);
	assert.equal(heardWords(note({ transcript, attachments: [{ id: "other", kind: "audio" }] })), null);
});

test("sound is cut at its quietest moment, and silence is left out", () => {
	const rate = 1000;
	// 60 s: talking with a pause at 25 s, then silence from 40 s.
	const sound = Float32Array.from({ length: 60 * rate }, (_, i) => (i >= 40 * rate || (i >= 25 * rate && i < 25.5 * rate) ? 0 : i % 2 ? 0.2 : -0.2));
	const cuts = soundWindows(sound, rate);
	assert.equal(cuts.length, 2);
	assert.ok(cuts[0].to >= 25 && cuts[0].to <= 25.6, `cut at ${cuts[0].to}`);
	assert.ok(cuts.every((c) => c.to - c.from <= 30.001));
	assert.deepEqual(soundWindows(new Float32Array(5 * rate), rate), []);
	// Every part of a long sound is in one window or another.
	const long = soundWindows(new Float32Array(100 * rate).fill(0.1), rate);
	assert.equal(long[0].from, 0);
	assert.ok(Math.abs(long.at(-1).to - 100) < 0.01);
	for (let i = 1; i < long.length; i++) assert.ok(Math.abs(long[i].from - long[i - 1].to) < 0.01);
});

test("sounds that aren't talking and stuck repeats are tidied away", () => {
	const cue = (start, text) => ({ start, end: start + 1, text });
	assert.deepEqual(tidyCues([cue(0, "[Music]"), cue(1, " Hello  there "), cue(2, "Hello there"), cue(3, "♪"), cue(4, "Yes (laughs)")]), [{ start: 1, end: 3, text: "Hello there" }, cue(4, "Yes (laughs)")]);
});

test("words go with a time every 15 seconds or so, and never past the limit", () => {
	const cues = [0, 5, 14, 16, 135].map((start) => ({ start, end: start + 1, text: `at ${start}` }));
	assert.equal(timedWords(cues), "[0:00] at 0 at 5 at 14\n[0:16] at 16\n[2:15] at 135");
	assert.equal(timedWords([]), "");
	assert.equal(timedWords([{ start: 0, end: 1, text: "x".repeat(MAX_SPOKEN * 2) }]).length, MAX_SPOKEN);
});

test("a video gives the moments that changed most, in order, and few when it is still", () => {
	assert.equal(lookTimes(0.4).length, 1);
	assert.equal(lookTimes(3600).length, 60);
	assert.ok(lookTimes(10).every((t) => t > 0 && t < 10));
	assert.deepEqual(pickScenes([0, 1, 90, 2, 60]), [0, 2, 4]);
	const busy = pickScenes(Array.from({ length: 60 }, (_, i) => 10 + i));
	assert.equal(busy.length, FRAMES);
	assert.deepEqual(busy, [...busy].sort((a, b) => a - b));
	assert.equal(busy[0], 0);
});
