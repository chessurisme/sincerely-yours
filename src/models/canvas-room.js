// Presenting the Canvas: when one line is shown, what lies across its way is put
// away so the two things it joins read as close. This is only the geometry (no
// DOM), so it is tested.

/**
 * Whether the straight way `s` ({ x1, y1, x2, y2 }) passes through `r` ({ x, y, w, h }),
 * or comes within `pad` of it.
 */
export function crosses(s, r, pad = 0) {
	const dx = s.x2 - s.x1;
	const dy = s.y2 - s.y1;
	const p = [-dx, dx, -dy, dy];
	const q = [s.x1 - (r.x - pad), r.x + r.w + pad - s.x1, s.y1 - (r.y - pad), r.y + r.h + pad - s.y1];
	let t0 = 0;
	let t1 = 1;
	for (let i = 0; i < 4; i++) {
		if (p[i] === 0) {
			if (q[i] < 0) return false;
			continue;
		}
		const t = q[i] / p[i];
		if (p[i] < 0) {
			if (t > t1) return false;
			t0 = Math.max(t0, t);
		} else {
			if (t < t0) return false;
			t1 = Math.min(t1, t);
		}
	}
	return true;
}
