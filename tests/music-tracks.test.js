// An album's tracks read from its page's Markdown (as Firecrawl gives it):
// each song's name and time, never the page's buttons. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { tracksFromMarkdown } from "../src/models/music-markdown.js";
import { isTrackJunk } from "../src/models/music-tracks.js";

const LIST = "OLAK5uy_nNiu-7idnKkBt0pGWsE2hncKvzpiHKH6Y";

test("a YouTube Music album gives its songs' names and times", () => {
	const md = [
		"# Timely!!",
		"Album • 1983",
		`![](https://yt3.googleusercontent.com/cover=w1425)`,
		"1",
		`[CAT'S EYE (NEW TAKE)](https://music.youtube.com/watch?v=6LgQUw4WKMs&list=${LIST})`,
		"2M plays",
		"3:10",
		"2",
		`[WINDY SUMMER](https://music.youtube.com/watch?v=-8WTumwpvmg&list=${LIST})`,
		"15M plays",
		"4:07",
		"6",
		`[悲しみがとまらない\u3000I CAN'T STOP THE LONELINESS](https://music.youtube.com/watch?v=H9R1Hl6sJeE&list=${LIST})`,
		"41M plays",
		"4:24",
		"Cancel",
		`[![](<Base64-Image-Removed>)](https://music.youtube.com/browse/MPREb_WvfLRZhniWf "ひなり")`,
		"[ひなり](https://music.youtube.com/browse/MPREb_WvfLRZhniWf)",
	].join("\n\n");
	const tracks = tracksFromMarkdown(md);
	assert.deepEqual(
		tracks.map((t) => [t.n, t.title, t.duration, t.videoId]),
		[
			[1, "CAT'S EYE (NEW TAKE)", 190, "6LgQUw4WKMs"],
			[2, "WINDY SUMMER", 247, "-8WTumwpvmg"],
			[3, "悲しみがとまらない I CAN'T STOP THE LONELINESS", 264, "H9R1Hl6sJeE"],
		],
	);
});

test("buttons and times that link to a video are not songs", () => {
	const md = [
		"[PLAY ALL](https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLx)",
		"[Shuffle play](https://www.youtube.com/watch?v=zzzzzzzzzzz&list=PLx)",
		"[4:07](https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLx&index=1)",
		'[Windy Summer](https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLx&index=1 "Windy Summer")',
		'[3:38](https://www.youtube.com/watch?v=bbbbbbbbbbb&list=PLx&index=2)',
		'[Stay By Me\\\nAnri](https://www.youtube.com/watch?v=bbbbbbbbbbb&list=PLx&index=2 "Stay By Me")',
	].join("\n\n");
	assert.deepEqual(
		tracksFromMarkdown(md).map((t) => [t.title, t.duration]),
		[
			["Windy Summer", 247],
			["Stay By Me", 218],
		],
	);
});

test("old cards' junk rows are told apart from names", () => {
	for (const junk of ["PLAY ALL", "Shuffle play", "Shuffle", "4:07", "1:02:03", ""]) assert.ok(isTrackJunk(junk), junk);
	for (const name of ["Remember Summer Days", "4:07 AM", "Play Date"]) assert.ok(!isTrackJunk(name), name);
});
