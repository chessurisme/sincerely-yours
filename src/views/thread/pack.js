// Where each card goes in a masonry, worked out from heights alone (no DOM),
// so it can be tested on its own.
//
// Most cards are one column wide and go under whichever column is shortest.
// A big card (a link with a cover picture, or a wide photo) is two columns
// wide, like the articles in a magazine feed: it goes where two columns side
// by side end highest. If those two columns end at different heights, the
// gap under the shorter one would stay empty, so a small card from just
// after it is moved up to fill that gap first, when it fits better than the
// gap left as it is.

/** How many cards ahead a gap may borrow from. */
const LOOK_AHEAD = 3;

/**
 * @param {{h: number, span: number}[]} items Card heights, and 1 or 2 columns wide.
 * @param {number} cols How many columns.
 * @param {number} gap Space between cards.
 * @param {number[]} [startTops] Where each column ends already (cards placed before).
 * @returns {{pos: {col: number, y: number}[], tops: number[]}} Each card's column
 *   and top, in the cards' own order, and where the columns end after them.
 */
export function packTiles(items, cols, gap, startTops) {
	const tops = startTops ? startTops.slice() : new Array(cols).fill(0);
	const pos = new Array(items.length);
	const done = new Array(items.length).fill(false);
	const span = (it) => Math.min(it.span > 1 ? 2 : 1, cols);

	const putSmall = (i, col) => {
		pos[i] = { col, y: tops[col] };
		tops[col] += items[i].h + gap;
		done[i] = true;
	};
	const shortest = () => tops.indexOf(Math.min(...tops));

	for (let i = 0; i < items.length; i++) {
		if (done[i]) continue;
		if (span(items[i]) === 1) {
			putSmall(i, shortest());
			continue;
		}
		// A big card: the pair of columns that ends highest, the leftmost on a tie.
		let col = 0;
		const pairTop = (c) => Math.max(tops[c], tops[c + 1] ?? tops[c]);
		for (let c = 1; c + span(items[i]) <= cols; c++) if (pairTop(c) < pairTop(col)) col = c;
		if (cols > 1) {
			// Fill the gap under the shorter of the two with small cards from just after.
			for (let j = i + 1; j < items.length && j <= i + LOOK_AHEAD; j++) {
				if (done[j] || span(items[j]) !== 1) continue;
				const low = tops[col] <= tops[col + 1] ? col : col + 1;
				const high = low === col ? col + 1 : col;
				const before = tops[high] - tops[low];
				const after = Math.abs(tops[low] + items[j].h + gap - tops[high]);
				if (before > gap && after < before) putSmall(j, low);
			}
		}
		const y = cols > 1 ? Math.max(tops[col], tops[col + 1]) : tops[col];
		pos[i] = { col, y };
		for (let c = col; c < col + span(items[i]); c++) tops[c] = y + items[i].h + gap;
		done[i] = true;
	}
	return { pos, tops };
}
