// Where each card goes in a masonry, worked out from heights alone (no DOM),
// so it can be tested on its own.
//
// Most cards are one column wide and go under whichever column is shortest.
// A big card (a link with a cover picture, or a wide photo) is two columns
// wide, like the articles in a magazine feed: it goes where two columns side
// by side end highest. If those two columns end at different heights, the
// space under the shorter one would stay empty, so:
//   1. a small card from just after it is moved up to fill that space first,
//      when it fits better than the space left as it is;
//   2. what is still empty is kept as a hole, and a small card that comes a
//      little later and fits in it goes there instead of at the bottom.
// Holes nothing fits in are left for the masonry to draw a little shelf in.

/** How many cards ahead a gap may borrow from. */
const LOOK_AHEAD = 3;
/** How many cards after a hole is made may still be moved up into it. */
const HOLE_REACH = 8;

/**
 * @typedef {{col: number, top: number, end: number, reach: number}} Hole
 *   Empty space in a column: cards may start at `top`, and must end (with
 *   the gap after them) by `end`. `reach` is how many more cards may fill it.
 * @param {{h: number, span: number}[]} items Card heights, and 1 or 2 columns wide.
 * @param {number} cols How many columns.
 * @param {number} gap Space between cards.
 * @param {{tops: number[], holes: Hole[]}} [start] Where each column ends
 *   already, and the holes left, from the cards placed before.
 * @returns {{pos: {col: number, y: number}[], tops: number[], holes: Hole[]}}
 *   Each card's column and top, in the cards' own order; where the columns
 *   end after them; and the holes still empty.
 */
export function packTiles(items, cols, gap, start) {
	const tops = start ? start.tops.slice() : new Array(cols).fill(0);
	let holes = start ? start.holes.map((h) => ({ ...h })) : [];
	const pos = new Array(items.length);
	const done = new Array(items.length).fill(false);
	const span = (it) => Math.min(it.span > 1 ? 2 : 1, cols);

	const putSmall = (i, col) => {
		pos[i] = { col, y: tops[col] };
		tops[col] += items[i].h + gap;
		done[i] = true;
	};
	const shortest = () => tops.indexOf(Math.min(...tops));
	// The highest hole a small card fits in, if any.
	const holeFor = (h) => {
		let best = null;
		for (const hole of holes) if (hole.reach > 0 && hole.top + h + gap <= hole.end && (!best || hole.top < best.top)) best = hole;
		return best;
	};
	const placed = () => {
		holes.forEach((h) => h.reach--);
		holes = holes.filter((h) => h.reach > 0 && h.end - gap - h.top > 0);
	};

	for (let i = 0; i < items.length; i++) {
		if (done[i]) continue;
		if (span(items[i]) === 1) {
			const hole = holeFor(items[i].h);
			// Only into a hole above where it would go otherwise.
			if (hole && hole.top < tops[shortest()]) {
				pos[i] = { col: hole.col, y: hole.top };
				hole.top += items[i].h + gap;
				done[i] = true;
			} else putSmall(i, shortest());
			placed();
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
		for (let c = col; c < col + span(items[i]); c++) {
			if (y > tops[c]) holes.push({ col: c, top: tops[c], end: y, reach: HOLE_REACH + 1 });
			tops[c] = y + items[i].h + gap;
		}
		done[i] = true;
		placed();
	}
	return { pos, tops, holes };
}

/**
 * The empty spaces left in a masonry, to draw in: the holes, and the foot of
 * every column shorter than the tallest. Each is a column and a top and
 * bottom edge, the gaps between cards left out.
 */
export function emptySpaces({ tops, holes }, gap) {
	const bottom = Math.max(...tops) - gap;
	const out = holes.map((h) => ({ col: h.col, top: h.top, bottom: h.end - gap }));
	tops.forEach((t, col) => out.push({ col, top: t, bottom }));
	return out.filter((s) => s.bottom - s.top > 0);
}

// ── Filling the gaps ────────────────────────────────────────────────────────
//
// What packing leaves empty (the space under the shorter column beside a big
// card, and the foot of every column shorter than the tallest) is given to
// the cards that can take it: a note, a quote, a palette and the like look
// right with a little more room in them. Each one grows by the golden ratio
// at most (to 1.618 times its own height, and never taller than 1.618 times
// its width), and the room is shared evenly between the cards above a gap,
// so no one card is stretched while its neighbors aren't.

export const PHI = (1 + Math.sqrt(5)) / 2;
/** Gaps smaller than this are left as they are. */
const MIN_GAP = 4;

/** `total` shared evenly between holders that can each take `caps[i]` at most. */
function share(total, caps) {
	const out = caps.map(() => 0);
	let open = caps.map((_, i) => i).filter((i) => caps[i] > 0);
	let left = total;
	while (left >= 1 && open.length) {
		const each = left / open.length;
		let used = 0;
		const next = [];
		for (const i of open) {
			const add = Math.min(caps[i] - out[i], each);
			out[i] += add;
			used += add;
			if (caps[i] - out[i] >= 1) next.push(i);
		}
		left -= used;
		if (used < 1) break;
		open = next;
	}
	return out.map(Math.floor);
}

/**
 * Grows the cards that can grow into the gaps packing left.
 * @param {{h: number, span: number, flex?: boolean}[]} items As given to
 *   packTiles, with `flex` on the cards that may grow.
 * @param {{pos: {col: number, y: number}[], tops: number[], holes: Hole[]}} packed
 * @param {number} cols
 * @param {number} gap
 * @param {number} colW The width of one column.
 * @returns {{pos: {col: number, y: number}[], grow: number[], tops: number[], holes: Hole[]}}
 *   Where each card goes now, how much taller each is, and what is still empty.
 */
export function fillGaps(items, packed, cols, gap, colW) {
	const pos = packed.pos.map((p) => ({ ...p }));
	const grow = new Array(items.length).fill(0);
	const tops = packed.tops.slice();
	const holes = packed.holes.map((h) => ({ ...h }));
	if (cols < 2) return { pos, grow, tops, holes };
	const span = (it) => Math.min(it.span > 1 ? 2 : 1, cols);
	const cap = (it) => (it.flex && span(it) === 1 ? Math.max(0, Math.min(it.h * PHI, colW * PHI) - it.h) : 0);
	const foot = Math.max(...tops);

	for (let c = 0; c < cols; c++) {
		// Everything in this column, top to bottom: its own cards, and the big ones that cross it.
		const here = [];
		items.forEach((it, i) => {
			if (pos[i].col === c || (span(it) === 2 && pos[i].col + 1 === c)) here.push(i);
		});
		here.sort((a, b) => packed.pos[a].y - packed.pos[b].y);
		// A run of small cards, then the gap under it (before a big card, or at the foot).
		let run = [];
		const fill = (free, hole) => {
			if (free >= MIN_GAP && run.length) {
				const add = share(free, run.map((i) => cap(items[i])));
				let moved = 0;
				run.forEach((i, k) => {
					pos[i].y += moved;
					grow[i] = add[k];
					moved += add[k];
				});
				if (hole) hole.top += moved;
				else tops[c] += moved;
			}
			run = [];
		};
		for (const i of here) {
			if (span(items[i]) === 1) {
				run.push(i);
				continue;
			}
			const last = run[run.length - 1];
			const end = last === undefined ? null : packed.pos[last].y + items[last].h + gap;
			if (end !== null) fill(packed.pos[i].y - end, holes.find((h) => h.col === c && h.end === packed.pos[i].y));
			run = [];
		}
		fill(foot - tops[c], null);
	}
	return { pos, grow, tops, holes };
}
