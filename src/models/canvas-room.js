// Making room while presenting: when a thing and the cards its lines reach are
// shown, the cards that sit between them are moved out of the way, and put back
// when the view moves on. This is only the maths (no DOM), so it is tested.
//
// A "unit" is a card that may move: { key, x, y, w, h }. A "segment" is the
// straight way from one shown card to another: { x1, y1, x2, y2 }. Every unit
// the segment crosses is pushed to one side of it, and so is everything beside
// it on that side in the same row or column, so the order stays and nothing piles up.

/**
 * How far each unit moves: Map(key -> [dx, dy]), only for units that move.
 * `pad` is the clear space kept on each side of a segment.
 */
export function roomFor(units, segments, pad = 24) {
	const shift = new Map(units.map((u) => [u.key, [0, 0]]));
	for (const s of segments) {
		const flat = Math.abs(s.x2 - s.x1) >= Math.abs(s.y2 - s.y1);
		// m is the way the segment mostly runs, c is across it.
		const i = flat ? 0 : 1;
		const j = 1 - i;
		const a = flat ? [s.x1, s.y1, s.x2, s.y2] : [s.y1, s.x1, s.y2, s.x2];
		const [m1, c1, m2, c2] = a[0] <= a[2] ? a : [a[2], a[3], a[0], a[1]];
		const run = m2 - m1 || 1;
		const crossAt = (m) => c1 + ((Math.min(m2, Math.max(m1, m)) - m1) / run) * (c2 - c1);
		const rects = units.map((u) => {
			const [dx, dy] = shift.get(u.key);
			const x = u.x + dx;
			const y = u.y + dy;
			const m = flat ? [x, x + u.w] : [y, y + u.h];
			const c = flat ? [y, y + u.h] : [x, x + u.w];
			return { u, m, c, low: (c[0] + c[1]) / 2 <= crossAt((m[0] + m[1]) / 2) };
		});
		let from = Infinity;
		let to = -Infinity;
		let dLow = 0; // a push to smaller c (negative)
		let dHigh = 0; // a push to larger c
		for (const r of rects) {
			const lo = Math.max(r.m[0], m1);
			const hi = Math.min(r.m[1], m2);
			if (lo >= hi) continue;
			const [p, q] = [crossAt(lo), crossAt(hi)];
			const bottom = Math.max(p, q) + pad;
			const top = Math.min(p, q) - pad;
			if (r.c[0] >= bottom || r.c[1] <= top) continue;
			from = Math.min(from, r.m[0]);
			to = Math.max(to, r.m[1]);
			if (r.low) dLow = Math.min(dLow, top - r.c[1]);
			else dHigh = Math.max(dHigh, bottom - r.c[0]);
		}
		if (from > to) continue;
		for (const r of rects) {
			if (r.m[1] <= from || r.m[0] >= to) continue;
			const d = r.low ? dLow : dHigh;
			if (d) shift.get(r.u.key)[j] += d;
		}
	}
	return new Map([...shift].filter(([, d]) => d[0] || d[1]));
}
