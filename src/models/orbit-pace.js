// How fast a new answer of Orbit's comes in, in ms (Kyle, Jan 2027). No DOM, tested.
const FIRST_GAP = 100; // ten words a second at the start
const FASTER = 0.99; // each word comes this much sooner after the one before
const LAST_GAP = 25; // and never sooner than this
const PIECE = 3000; // a skeleton shows for three seconds
const PIECE_MOST = 5000; // and for five at most
const PER_ROW = 250; // longer for each row of a list in it

/**
 * `parts`: an answer's, in order, each a count of words or "piece" (code, a callout).
 * `boxes`: how many rows each box under it has. Gives when each comes: for words a list of
 * times, for a piece or a box { start, end } of its skeleton. Boxes start together once the
 * words are done. `end` is when the words are done.
 */
export function arriveTimes(parts, boxes = []) {
	let at = 0;
	let gap = FIRST_GAP;
	const times = parts.map((p) => {
		if (p === "piece") {
			const start = Math.round(at);
			at += PIECE;
			return { start, end: Math.round(at) };
		}
		return Array.from({ length: p }, () => {
			const now = Math.round(at);
			at += gap;
			gap = Math.max(LAST_GAP, gap * FASTER);
			return now;
		});
	});
	const end = Math.round(at);
	return { parts: times, end, boxes: boxes.map((rows, i) => ({ start: end, end: end + Math.min(PIECE_MOST, PIECE + i * 500 + rows * PER_ROW) })) };
}
