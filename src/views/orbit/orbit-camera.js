// The Orbits map's camera: what part of the sky shows and how near. Everything on
// screen is `(world * k) + (x, y)` from the middle of the map.
export function orbitCamera({ min, max, still, moved }) {
	const view = { x: 0, y: 0, k: 1 };
	const size = { width: 0, height: 0, left: 0, top: 0 };
	let aim = null;
	let frame = 0;
	let last = 0;
	const clamp = (k) => Math.min(max, Math.max(min(), k));
	const step = (now) => {
		frame = 0;
		if (!aim) return;
		const ease = still() ? 1 : 1 - Math.pow(0.86, Math.min(64, now - last) / 16.667);
		last = now;
		// The zoom glides by ratio, so near and far feel the same speed.
		view.k *= Math.pow(aim.k / view.k, ease);
		view.x += (aim.x - view.x) * ease;
		view.y += (aim.y - view.y) * ease;
		if (Math.abs(aim.x - view.x) + Math.abs(aim.y - view.y) < 0.4 && Math.abs(aim.k / view.k - 1) < 0.002) {
			Object.assign(view, aim);
			aim = null;
		}
		moved(!aim);
		if (aim) frame = requestAnimationFrame(step);
	};
	const glide = (goal) => {
		aim = goal;
		last = performance.now();
		if (!frame) frame = requestAnimationFrame(step);
	};
	const stop = () => {
		aim = null;
		cancelAnimationFrame(frame);
		frame = 0;
	};
	const around = (from, k, cx, cy) => {
		const px = cx - size.left - size.width / 2;
		const py = cy - size.top - size.height / 2;
		return { k, x: px - ((px - from.x) * k) / from.k, y: py - ((py - from.y) * k) / from.k };
	};
	return {
		view,
		size,
		stop,
		get goal() {
			return aim || view;
		},
		/** At once, with no glide. */
		set(next) {
			stop();
			Object.assign(view, next, { k: clamp(next.k) });
			moved(true);
		},
		/** Glides until world point (wx, wy) is in the middle, at zoom `k`. */
		to(wx, wy, k) {
			const near = clamp(k);
			glide({ x: -wx * near, y: -wy * near, k: near });
		},
		pan(dx, dy) {
			stop();
			view.x += dx;
			view.y += dy;
			moved(false);
		},
		/** Zooms at once around the point (cx, cy) of the window: a pinch. */
		zoomAt(k, cx, cy) {
			stop();
			Object.assign(view, around(view, clamp(k), cx, cy));
			moved(false);
		},
		/** Glides nearer or farther around a point (the middle of the map when none is given). */
		zoomBy(factor, cx = size.left + size.width / 2, cy = size.top + size.height / 2) {
			const from = aim || view;
			glide(around(from, clamp(from.k * factor), cx, cy));
		},
		/** The place in the world under a point of the window. */
		worldAt: (cx, cy) => ({ x: (cx - size.left - size.width / 2 - view.x) / view.k, y: (cy - size.top - size.height / 2 - view.y) / view.k }),
	};
}
