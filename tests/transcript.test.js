// A video's transcript: YouTube's caption XML read into lines, the track
// picked for the reader, the line playing at a time, and what a note keeps.
// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { captionTracks, parseTimedText, pickTrack, xmlText } from "../api/_youtube-captions.js";
import { normalizeTranscript } from "../src/models/note-schema.js";
import { cueAt, paragraphsOf } from "../src/utils/subtitles.js";

test("the plain caption shape is read, its markup escaped twice", () => {
	const xml = `<?xml version="1.0" encoding="utf-8" ?><transcript>
		<text start="0.5" dur="2.1">Hello &amp;amp; welcome</text>
		<text start="2.6" dur="3">it&amp;#39;s &amp;lt;i&amp;gt;fine&amp;lt;/i&amp;gt;</text>
		<text start="9" dur="1"></text>
	</transcript>`;
	assert.deepEqual(parseTimedText(xml), [
		{ start: 0.5, end: 2.6, text: "Hello & welcome" },
		{ start: 2.6, end: 5.6, text: "it's fine" },
	]);
});

test("srv3 is read too, in milliseconds, and overlapping lines end when the next begins", () => {
	const xml = `<timedtext format="3"><body>
		<p t="1000" d="4000"><s>one</s><s t="300"> two</s></p>
		<p t="3000" d="2000">three</p>
	</body></timedtext>`;
	assert.deepEqual(parseTimedText(xml), [
		{ start: 1, end: 3, text: "one two" },
		{ start: 3, end: 5, text: "three" },
	]);
});

test("entities by number", () => {
	assert.equal(xmlText("caf&#233; &#x1F600;"), "café 😀");
});

test("only YouTube's own caption links are kept", () => {
	const player = {
		captions: {
			playerCaptionsTracklistRenderer: {
				captionTracks: [
					{ baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=srv3", languageCode: "en", name: { simpleText: "English" } },
					{ baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr", languageCode: "en", kind: "asr", name: { runs: [{ text: "English (auto-generated)" }] } },
					{ baseUrl: "https://evil.example/timedtext?", languageCode: "fr" },
				],
			},
		},
	};
	const tracks = captionTracks(player);
	assert.equal(tracks.length, 2);
	assert.equal(tracks[0].url, "https://www.youtube.com/api/timedtext?v=x&lang=en");
	assert.equal(tracks[1].auto, true);
	assert.deepEqual(captionTracks({}), []);
});

test("the track picked: asked for, then the reader's language, written before automatic", () => {
	const tracks = [
		{ lang: "es", auto: true },
		{ lang: "fil", auto: false },
		{ lang: "en", auto: true },
		{ lang: "en", auto: false },
	];
	assert.deepEqual(pickTrack(tracks, "en", "", true), { lang: "en", auto: true });
	assert.deepEqual(pickTrack(tracks, "fil"), { lang: "fil", auto: false });
	assert.deepEqual(pickTrack(tracks, "", "en-US"), { lang: "en", auto: false });
	assert.deepEqual(pickTrack(tracks, "", "es"), { lang: "es", auto: true });
	assert.deepEqual(pickTrack(tracks, "", "ja"), { lang: "en", auto: false });
	assert.deepEqual(pickTrack([{ lang: "ko", auto: true }], "", "ja"), { lang: "ko", auto: true });
	assert.equal(pickTrack([]), null);
});

test("the line playing at a time", () => {
	const cues = [
		{ start: 1, end: 3, text: "a" },
		{ start: 3, end: 6, text: "b" },
		{ start: 10, end: 12, text: "c" },
	];
	assert.equal(cueAt(cues, 0), -1);
	assert.equal(cueAt(cues, 1), 0);
	assert.equal(cueAt(cues, 2.9), 0);
	assert.equal(cueAt(cues, 3), 1);
	// A pause between lines keeps the last one said.
	assert.equal(cueAt(cues, 8), 1);
	assert.equal(cueAt(cues, 11), 2);
	assert.equal(cueAt(cues, 30), -1);
	assert.equal(cueAt([], 5), -1);
});

test("a note keeps a tidy transcript, or none", () => {
	assert.equal(normalizeTranscript(null), null);
	assert.equal(normalizeTranscript({ cues: [] }), null);
	assert.equal(normalizeTranscript({ cues: [{ start: "1", text: "x" }] }), null);
	assert.deepEqual(normalizeTranscript({ cues: [{ start: 1.23456, end: 0, text: "  hi  " }], from: "YouTube", lang: "en", name: "English", auto: true }), {
		cues: [{ start: 1.235, end: 1.235, text: "hi" }],
		from: "YouTube",
		lang: "en",
		name: "English",
		auto: true,
	});
	assert.deepEqual(normalizeTranscript({ cues: [{ start: 0, end: 2, text: "x" }], from: "elsewhere", lang: "bad lang!" }), { cues: [{ start: 0, end: 2, text: "x" }], from: "file" });
});

test("lines become paragraphs at a pause, a new speaker, or a long run that ends a sentence", () => {
	const cue = (start, text, end = start + 1) => ({ start, end, text });
	assert.deepEqual(paragraphsOf([cue(0, "Hello there."), cue(1, "How are you?"), cue(5, "After a pause."), cue(6, ">> Someone else.")]), [[0, 1], [2], [3]]);
	// Automatic captions: no full stops, no pauses; cut once very long.
	const words = "one two three four five six seven eight nine ten";
	const auto = Array.from({ length: 30 }, (_, i) => cue(i, words, i + 1));
	const groups = paragraphsOf(auto);
	assert.ok(groups.length > 1);
	assert.deepEqual(groups.flat(), auto.map((_, i) => i));
	assert.ok(groups.every((g) => g.length <= 11));
	assert.deepEqual(paragraphsOf([]), []);
});

test("a sync keeps a loaded transcript: from the copy that has one, or the newer", async () => {
	const { keepWriting } = await import("../src/models/note-guard.js");
	const tA = { cues: [{ start: 0, end: 1, text: "older" }], from: "file", name: "a.srt", at: "2026-11-01T00:00:00.000Z" };
	const tB = { cues: [{ start: 0, end: 1, text: "newer" }], from: "file", name: "b.srt", at: "2026-11-02T00:00:00.000Z" };
	const base = { id: "v", title: "", body: "x", createdAt: "2026-10-01T00:00:00.000Z" };
	// The other device (or an older copy of the app) edited the note and has no transcript.
	const incoming = { ...base, annotation: "my note", updatedAt: "2026-11-03T00:00:00.000Z" };
	const here = { ...base, transcript: tA, updatedAt: "2026-11-01T00:00:00.000Z" };
	const kept = keepWriting(incoming, here);
	assert.equal(kept.transcript, tA);
	assert.equal(kept.annotation, "my note");
	assert.ok(kept.updatedAt > incoming.updatedAt, "newer, so it goes back up to Drive");
	// Both have one: the one loaded later.
	assert.equal(keepWriting({ ...incoming, transcript: tA }, { ...here, transcript: tB }).transcript, tB);
	// Nothing to keep: the incoming copy itself.
	const same = { ...incoming, transcript: tB };
	assert.equal(keepWriting(same, { ...here, transcript: tA }), same);
	// The time it was loaded survives the note's schema.
	assert.equal(normalizeTranscript(tB).at, tB.at);
});

test("a transcript goes up in the Drive backup and comes back whole", async () => {
	const { parseBackup } = await import("../src/models/backup.js");
	const { EXPORT_SIGNATURE } = await import("../src/config/constants.js");
	const transcript = { cues: [{ start: 1, end: 2.5, text: "Café, line one" }], from: "file", name: "talk.srt", at: "2026-11-04T01:00:00.000Z" };
	const note = { id: "v1", title: "Talk", body: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-04T01:00:00.000Z", transcript };
	const back = parseBackup(JSON.stringify({ app: EXPORT_SIGNATURE, version: 1, notes: [note] }));
	assert.deepEqual(back.notes[0].transcript, transcript);
});
