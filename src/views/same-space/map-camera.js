// The map's camera: what part of the sky shows and how big. It glides to a
// place, follows a star, or zooms around a point, and fades the names in as it nears.
import { spaceRadius, STAR_EDGE } from "../../models/constellation.js";

const R = 100; // the constellation's radius, in its own units

export function mapCamera({ svg, world, spaceExtent }, nodes, { whole, still }) {
	const view = { x: 0, y: 0, k: 1 };
	let halfWidth = 125;
	let aim = null; // where the camera glides to: { x, y, k }, or { node, k } to follow a star
	let glide = null; // a wheel zoom on its way: { k, px, py, wx, wy }, the point (px, py) holding world point (wx, wy)
	// The map fits its height too: the stars now reach the circle's edge, and a wide window cut the top and bottom off.
	const room = () => Math.min(halfWidth - 16, 125 - 12, R * 1.1);
	const fit = () => {
		const shown = nodes.filter((n) => n.shown);
		if (whole && shown.length < nodes.length) {
			// While the timelapse runs the camera holds still, framing the space it will become.
			return { x: 0, y: 0, k: room() / ((spaceExtent || spaceRadius(nodes.length)) + 12) };
		}
		let ext = whole ? 20 : STAR_EDGE + 10; // the whole circle shows, not only its stars
		let cx = 0;
		let cy = 0;
		for (const n of shown) {
			cx += n.x / shown.length;
			cy += n.y / shown.length;
		}
		for (const n of shown) ext = Math.max(ext, Math.abs(n.x - cx) + 10, Math.abs(n.y - cy) + 10);
		const k = whole ? room() / ext : Math.min(1.8, Math.max(0.35, room() / ext));
		return { x: -cx * k, y: -cy * k, k };
	};
	let fitK = 1;
	let paintedTransform = "";
	let paintedZoom = "";
	let paintedFit = 0;
	const paintView = () => {
		const zoom = view.k.toFixed(4);
		const transform = `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${zoom})`;
		if (transform !== paintedTransform) {
			paintedTransform = transform;
			world.setAttribute("transform", transform);
			if (whole && painted.named) nameOnScreen();
		}
		if (paintedZoom === zoom && paintedFit === fitK) return;
		paintedZoom = zoom;
		paintedFit = fitK;
		// Names fade in as the map is zoomed in past where it opens: the closest
		// ones first, the rest a little later. In the whole space, from 2.5 times
		// its opening zoom, since that depends on how many cards there are.
		// Each of these is read by every star's name, so writing one makes the
		// browser style them all again: with a thousand stars, a write on every
		// frame of a zoom took 100 ms a frame. So they are written in steps, and
		// only when they change: the fade in tenths, and the names' size (--k) only
		// while some names show, in steps of about 12%, too small to see. In the whole
		// space only the names of stars on screen are laid out (nameOnScreen).
		const fade = (from, to) => (Math.round(Math.min(1, Math.max(0, (view.k - from) / (to - from))) * 10) / 10).toFixed(1);
		const base = whole ? fitK * 2.5 : 2;
		const near = fade(base, base + 0.8 * (whole ? fitK : 1));
		const far = fade(base + 0.8 * (whole ? fitK : 1), base + 1.6 * (whole ? fitK : 1));
		const named = near !== "0.0" || far !== "0.0";
		const k = (named ? Math.pow(1.12, Math.round(Math.log(view.k) / Math.log(1.12))) : Number(painted.k) || view.k).toFixed(3);
		if (near !== painted.near) world.style.setProperty("--names-near", (painted.near = near));
		if (far !== painted.far) world.style.setProperty("--names", (painted.far = far));
		if (k !== painted.k) world.style.setProperty("--k", (painted.k = k));
		// With every name faded out, the names leave the layout (but a pointed-at or chosen star's).
		if (named !== painted.named) {
			world.classList.toggle("constellation__world--nameless", !(painted.named = named));
			if (whole && named) nameOnScreen();
		}
	};
	/** The whole space, zoomed in: marks the stars on screen (and a little past it), whose names may show. */
	const nameOnScreen = () => {
		const margin = 20;
		for (const n of nodes) {
			if (!n.shown) continue;
			const on = Math.abs(view.x + n.x * view.k) < halfWidth + margin && Math.abs(view.y + n.y * view.k) < 125 + margin;
			if (on !== !!n.named) n.g.classList.toggle("is-named", (n.named = on));
		}
	};
	const painted = { near: "", far: "", k: "", named: null };
	const clampK = (k) => Math.min(Math.max(4, fitK * 8), Math.max(Math.min(0.4, fitK * 0.5), k));
	/** A point on screen, in the svg's own units. */
	const svgPoint = (cx, cy) => {
		const m = svg.getScreenCTM();
		return m ? new DOMPoint(cx, cy).matrixTransform(m.inverse()) : { x: 0, y: 0 };
	};
	const toWorld = (cx, cy) => {
		const p = svgPoint(cx, cy);
		return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
	};
	return {
		view,
		fit,
		/** The zoom the map opened at. */
		get opening() {
			return fitK;
		},
		paint: paintView,
		toWorld,
		/** Frames every star at once, as the map opens. */
		open() {
			Object.assign(view, fit());
			fitK = view.k;
		},
		/** Frames every star at once. */
		snap() {
			Object.assign(view, fit());
			paintView();
		},
		/** Glides to a place { x, y, k }, or follows a star { node, k }. Null: stays. */
		glideTo(goal) {
			glide = null;
			aim = goal;
		},
		/** Glides `factor` nearer or farther, from where it is now. */
		zoomBy(factor) {
			glide = null;
			aim = { x: view.x, y: view.y, k: clampK(view.k * factor) };
		},
		/** Zooms to `k` at once, keeping the point under (cx, cy) where it is. */
		zoomAt(k, cx, cy) {
			aim = glide = null;
			const p = svgPoint(cx, cy);
			const w = { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
			view.k = clampK(k);
			view.x = p.x - w.x * view.k;
			view.y = p.y - w.y * view.k;
			paintView();
		},
		/** Each notch of a wheel adds to where the glide is headed, around the point under the cursor now. */
		wheel(deltaY, cx, cy) {
			const k = clampK((glide ? glide.k : view.k) * Math.exp(-deltaY * 0.0015));
			if (still) return this.zoomAt(k, cx, cy);
			const p = svgPoint(cx, cy);
			aim = null;
			glide = { k, px: p.x, py: p.y, wx: (p.x - view.x) / view.k, wy: (p.y - view.y) / view.k };
		},
		/** Moves by so many pixels on screen. */
		pan(dx, dy) {
			const m = svg.getScreenCTM();
			const per = m ? 1 / m.a : 1;
			this.shift(dx * per, dy * per);
		},
		/** Moves by so many of the map's units. */
		shift(dx, dy) {
			aim = glide = null;
			view.x += dx;
			view.y += dy;
		},
		unfollow() {
			if (aim?.node) aim = null;
		},
		/** The window changed size. */
		resize() {
			halfWidth = (125 * svg.clientWidth) / Math.max(1, svg.clientHeight);
			svg.setAttribute("viewBox", `${-halfWidth} -125 ${halfWidth * 2} 250`);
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
			const ease = still || Math.abs(goal.x - view.x) > 0.5 ? 1 : 1 - Math.pow(0.9, dt / 16.667);
			view.x += (goal.x - view.x) * ease;
			view.y += (goal.y - view.y) * ease;
			view.k += (goal.k - view.k) * ease;
			moving = moving || Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) + Math.abs(goal.k - view.k) * 50 > 0.05;
			if (!aim.node && !moving) aim = null;
			return moving;
		},
	};
}
