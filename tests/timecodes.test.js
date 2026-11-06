// Times typed in a note (0:45, 1:02:30) that jump the reader's video. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findTimecodes } from "../src/utils/timecodes.js";

test("minutes:seconds and hours:minutes:seconds become seconds", () => {
	assert.deepEqual(findTimecodes("00:00").map((t) => t.seconds), [0]);
	assert.deepEqual(findTimecodes("at 0:45 and 12:30").map((t) => t.seconds), [45, 750]);
	assert.deepEqual(findTimecodes("1:02:30").map((t) => t.seconds), [3750]);
});

test("a time is found with its place in the text", () => {
	const [t] = findTimecodes("see 1:20 here");
	assert.equal(t.text, "1:20");
	assert.equal(t.index, 4);
	assert.equal(t.length, 4);
});

test("things that only look like times are skipped", () => {
	assert.deepEqual(findTimecodes("meet at 10:45am"), []);
	assert.deepEqual(findTimecodes("v1:20 and abc12:30"), []);
	assert.deepEqual(findTimecodes("ratio 12:345"), []);
	assert.deepEqual(findTimecodes("seconds 00:60"), []);
	assert.deepEqual(findTimecodes(""), []);
	assert.deepEqual(findTimecodes(null), []);
});

// The notes pad: a time in the text is marked, and a click on it moves the video.
test("the notes pad marks times, skips code, and a click seeks", async () => {
	const { EditorState } = await import("prosemirror-state");
	const { parseMarkdown } = await import("../src/models/markdown-schema.js");
	const { timecodesPlugin, setTimeSeeker } = await import("../src/views/editor/timecodes.js");
	const doc = parseMarkdown("Intro 0:45 here\n\n`1:20` and 1:02:30");
	const plugin = timecodesPlugin();
	const state = EditorState.create({ doc, plugins: [plugin] });
	const decos = plugin.getState(state);
	const found = decos.find().map((d) => [doc.textBetween(d.from, d.to), d.type.attrs["data-timecode"]]);
	assert.deepEqual(found, [["0:45", "45"], ["1:02:30", "3750"]]);

	const seeked = [];
	setTimeSeeker((s) => seeked.push(s) || true);
	const el = { dataset: { timecode: "45" } };
	const event = { target: { closest: (sel) => (sel === "[data-timecode]" ? el : null) }, preventDefault() {} };
	const handled = plugin.props.handleDOMEvents.click({}, event);
	assert.equal(handled, true);
	assert.deepEqual(seeked, [45]);
});
