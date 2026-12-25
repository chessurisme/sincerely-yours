// The map's camera: what part of the sky shows and how big. It glides to a
// place, follows a star, or zooms around a point, and fades the names in as it nears.
import { spaceRadius, STAR_EDGE } from "../../models/constellation.js";

const R = 100; // the constellation's radius, in its own units

export function mapCamera(canvas, nodes, { whole, still }) {
	/** The canvas on screen, measured when the window changes size. `unit`: pixels to one of the camera's units, 250 to its height. */
	const screen = { left: 0, top: 0, width: 0, height: 0, unit: 1 };
	const view = { x: 0, y: 0, k: 1 };
	let halfWidth = 125;
	let aim = null; // where the camera glides to: { x, y, k }, or { node, k } to follow a star
	let glide = null; // a wheel zoom on its way: { k, px, py, wx, wy }, the point (px, py) holding world point (wx, wy)
	// The map fits its height too: the stars now reach the circle's edge, and a wide window cut the top and bottom off.
	const room = () => Math.min(halfWidth - 16, 125 - 12, R * 1.1);
	const fit = () => {
		// The whole circle shows, not only its stars; the camera holds still while the timelapse fills it.
		if (whole) return { x: 0, y: 0, k: room() / (spaceRadius(nodes.length) + 12) };
		const shown = nodes.filter((n) => n.shown);
		let ext = STAR_EDGE + 10;
		let cx = 0;
		let cy = 0;
		for (const n of shown) {
			cx += n.x / shown.length;
			cy += n.y / shown.length;
		}
		for (const n of shown) ext = Math.max(ext, Math.abs(n.x - cx) + 10, Math.abs(n.y - cy) + 10);
		const k = Math.min(1.8, Math.max(0.35, room() / ext));
		return { x: -cx * k, y: -cy * k, k };
	};
	let fitK = 1;
	/**
	 * How far the names have faded in, 0 to 1, as the map is zoomed in past where
	 * it opens: the closest ones first (`near`), the rest a little later. In the
	 * whole space, from 2.5 times its opening zoom, since that depends on how many
	 * cards there are.
	 */
	const names = () => {
		const fade = (from, to) => Math.min(1, Math.max(0, (view.k - from) / (to - from)));
		const base = whole ? fitK * 2.5 : 2;
		const span = 0.8 * (whole ? fitK : 1);
		return { near: fade(base, base + span), far: fade(base + span, base + span * 2) };
	};
	const clampK = (k) => Math.min(Math.max(4, fitK * 8), Math.max(Math.min(0.4, fitK * 0.5), k));
	/** A point on screen, in the camera's units, from the middle. */
	const pointAt = (cx, cy) => ({ x: (cx - screen.left - screen.width / 2) / screen.unit, y: (cy - screen.top - screen.height / 2) / screen.unit });
	const toWorld = (cx, cy) => {
		const p = pointAt(cx, cy);
		return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
	};
	return {
		view,
		fit,
		/** The zoom the map opened at. */
		get opening() {
			return fitK;
		},
		screen,
		names,
		toWorld,
		/** Frames every star at once. */
		open() {
			Object.assign(view, fit());
			fitK = view.k;
		},
		/** Glides to a place { x, y, k }, or follows a star { node, k }. Null: stays. */
		glideTo(goal) {
			glide = null;
			aim = goal;
		},
		/** Glides `factor` nearer or farther, from where it is now. */
		zoomBy(factor) {
			glide = null;
			// Around the middle of the screen, wherever the sky was moved to.
			const k = clampK((aim && !aim.node ? aim.k : view.k) * factor);
			aim = { x: (view.x * k) / view.k, y: (view.y * k) / view.k, k };
		},
		/** Zooms to `k` at once, keeping the point under (cx, cy) where it is. */
		zoomAt(k, cx, cy) {
			aim = glide = null;
			const p = pointAt(cx, cy);
			const w = { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
			view.k = clampK(k);
			view.x = p.x - w.x * view.k;
			view.y = p.y - w.y * view.k;
		},
		/** Each notch of a wheel adds to where the glide is headed, around the point under the cursor now. */
		wheel(deltaY, cx, cy) {
			const k = clampK((glide ? glide.k : view.k) * Math.exp(-deltaY * 0.0015));
			if (still) return this.zoomAt(k, cx, cy);
			const p = pointAt(cx, cy);
			aim = null;
			glide = { k, px: p.x, py: p.y, wx: (p.x - view.x) / view.k, wy: (p.y - view.y) / view.k };
		},
		/** Moves by so many pixels on screen. */
		pan(dx, dy) {
			this.shift(dx / screen.unit, dy / screen.unit);
		},
		/** Moves by so many of the map's units. */
		shift(dx, dy) {
			aim = glide = null;
			view.x += dx;
			view.y += dy;
		},
		/** Glides to a star that is off the screen, no nearer than now. */
		reveal(n) {
			if (Math.abs(view.x + n.x * view.k) > halfWidth - 10 || Math.abs(view.y + n.y * view.k) > 115) this.glideTo({ x: -n.x * view.k, y: -n.y * view.k, k: view.k });
		},
		unfollow() {
			if (aim?.node) aim = null;
		},
		/** The window changed size. */
		resize() {
			const { left, top, width, height } = canvas.getBoundingClientRect();
			Object.assign(screen, { left, top, width, height, unit: Math.max(1, height) / 250 });
			halfWidth = width / 2 / screen.unit;
			fitK = fit().k;
		},
		/** One frame of a wheel's zoom. True while it moves. */
		stepZoom(dt) {
			if (!glide) return false;
			// It glides to its scale around the point it began at, so that
			// point stays under the cursor the whole way.
			view.k += (glide.k - view.k) * (1 - Math.pow(0.8, dt / 16.667));
			if (Math.abs(glide.k - view.k) < 0.0005) view.k = glide.k;
			view.x = glide.px - glide.wx * view.k;
			view.y = glide.py - glide.wy * view.k;
			const gliding = view.k !== glide.k;
			if (!gliding) glide = null;
			return gliding;
		},
		/** One frame towards where it is headed. `moving`: whether anything else moves. True while something does. */
		stepAim(dt, moving) {
			if (!aim) return moving;
			const k = aim.k;
			const goal = aim.node ? { x: -aim.node.x * k, y: -aim.node.y * k, k } : aim;
			const ease = still ? 1 : 1 - Math.pow(0.9, dt / 16.667);
			view.x += (goal.x - view.x) * ease;
			view.y += (goal.y - view.y) * ease;
			view.k += (goal.k - view.k) * ease;
			moving = moving || Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) + Math.abs(goal.k - view.k) * 50 > 0.05;
			if (!aim.node && !moving) aim = null;
			return moving;
		},
	};
}
