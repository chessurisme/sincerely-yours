// Times written in a note, such as 0:45, 12:30 or 1:02:30, that jump the
// reader's video to that moment. A time must stand alone: "10:45am", "v1:20"
// or "12:345" are not times.
const TIME_RE = /(?<![\w:])(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)(?![\w:])/g;

/** Every time in `text`: { index, length, text, seconds }, in order. */
export function findTimecodes(text) {
	const out = [];
	for (const m of (text || "").matchAll(TIME_RE)) {
		const hours = m[1] ? Number(m[1]) : 0;
		out.push({
			index: m.index,
			length: m[0].length,
			text: m[0],
			seconds: hours * 3600 + Number(m[2]) * 60 + Number(m[3]),
		});
	}
	return out;
}
