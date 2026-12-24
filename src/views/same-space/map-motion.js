// What moves the map, frame by frame: the stars' springs, the opening burst, and
// the whole space's timelapse. GSAP's clock runs it, and sleeps once all is still.
import { gsap } from "gsap";
import { arrivalSpot, stepSpace, stepStars } from "../../models/constellation.js";

// The whole space fills in at about 6.5 stars a second, as the recording does at
// its true speed, and never takes longer than this, however many cards there are.
const ARRIVALS_PER_SECOND = 6.5;
const ARRIVALS_AT_MOST_MS = 40000;

/**
 * `onSettling(on)`: with reduced motion the whole space is laid out unseen first;
 * called as that starts and ends. `animations`: the map's gsap.context.
 */
export function mapMotion({ nodes, links, connected }, drawing, camera, { whole, still, animations, onSettling }) {
	let dragged = null;
	let grip = null; // the pointer holding `dragged`, on screen: { x, y }
	let ticking = false;
	let quiet = 0;
	let elapsed = 0;
	let simulationTime = 0;
	let energy = 0;
	// Once the stars have settled they rest: moving or zooming the sky then
	// doesn't step them, so no star is placed again on those frames (with a
	// thousand stars, placing each one again made every frame style them all).
	// Holding a star, letting go of one or new stars arriving stirs them again.
	let resting = false;
	let stillFor = 0;
	let burst = null; // the constellation's opening timeline, while it runs
	let arriving = 0; // the whole space: how many stars have arrived
	let due = 0; // the whole space: arrivals owed to the clock
	let settling = 0;
	const perSecond = Math.max(ARRIVALS_PER_SECOND, (nodes.length * 1000) / ARRIVALS_AT_MOST_MS);
	const step = () => (whole ? stepSpace(nodes, links, dragged) : stepStars(nodes, links, dragged));
	/** One star of the whole space arrives: beside a star it is joined to, fading in with its threads. */
	const arrive = (i, quietly = false) => {
		const n = nodes[i];
		Object.assign(n, arrivalSpot(i, nodes, connected[i]), { vx: 0, vy: 0, shown: true });
		n.g.classList.remove("is-waiting");
		if (!quietly) n.g.classList.add("is-arriving");
		drawing.redraw();
		arriving = i + 1;
	};
	const paint = () => {
		drawing.paintStars(camera.view.k);
		camera.paint();
	};
	const timelapse = () => {
		for (const n of nodes) { n.shown = false; n.x = n.y = n.vx = n.vy = 0; n.g.classList.add("is-waiting"); n.g.classList.remove("is-arriving"); }
		drawing.redraw();
		arriving = 0;
		due = 1; // the first star shows at once
		if (!still || !nodes.length) return;
		// Prepare the static layout in short batches so the map stays responsive
		// while the stars settle out of view.
		cancelAnimationFrame(settling);
		onSettling(true);
		let steps = 0;
		const settle = () => {
			const deadline = performance.now() + 8;
			while (arriving < nodes.length && performance.now() < deadline) arrive(arriving, true);
			while (arriving === nodes.length && steps < 300 && performance.now() < deadline) { step(); steps++; }
			if (steps < 300) { settling = requestAnimationFrame(settle); return; }
			settling = 0;
			camera.open();
			paint();
			onSettling(false);
		};
		settling = requestAnimationFrame(settle);
	};
	if (whole) timelapse();
	else for (let i = 0; i < 150; i++) step();
	camera.open();
	// Opening the constellation: the stars begin bunched at under a third of
	// their spread, burst out a fifth past their places in about 0.13 s, hold
	// there a moment, then ease back in by about 0.5 s. The camera stays on the
	// settled map, so the group grows to fill it. The springs wait until the
	// burst is over; grabbing a star ends it at once.
	if (!still && !whole) {
		const home = nodes.map((n) => ({ x: n.x, y: n.y }));
		const spread = { s: 0.3 };
		const place = () => nodes.forEach((n, i) => { n.x = home[i].x * spread.s; n.y = home[i].y * spread.s; n.vx = n.vy = 0; });
		place();
		animations.add(() => {
			burst = gsap.timeline({ paused: true, onUpdate: place, onComplete: () => { burst = null; } })
				.to(spread, { s: 1.2, duration: 0.13, ease: "power3.out" })
				.to(spread, { s: 1, duration: 0.3, delay: 0.06, ease: "power2.out" });
		});
		// Building the map takes a while; started at once, the burst would be half over by its first frame.
		requestAnimationFrame(() => requestAnimationFrame(() => burst?.play()));
	}
	const frame = (_, delta) => {
		if (document.hidden || settling) return;
		const dt = Math.min(50, delta);
		elapsed += dt;
		let moving = false;
		if (whole && arriving < nodes.length) {
			due += (dt / 1000) * perSecond;
			while (due >= 1 && arriving < nodes.length) { due--; arrive(arriving); }
			moving = true;
		}
		moving = camera.stepZoom(dt) || moving;
		if (dragged && grip) {
			// A held star stays under the pointer, even while the map zooms under it.
			const w = camera.toWorld(grip.x, grip.y);
			dragged.x = w.x;
			dragged.y = w.y;
		}
		simulationTime = Math.min(50, simulationTime + dt);
		while (simulationTime >= 16.667) { if (!burst && !resting) energy = step(); simulationTime -= 16.667; }
		const growingNow = whole && arriving < nodes.length;
		stillFor = energy < 0.0005 && !dragged && !burst && !growingNow ? stillFor + dt : 0;
		if (stillFor > 450) resting = true;
		if (burst) moving = true;
		moving = camera.stepAim(dt, moving);
		paint();
		quiet = energy < 0.0005 && !dragged && !moving ? quiet + dt : 0;
		// The timelapse keeps the clock going until the last star has arrived.
		const growing = whole && arriving < nodes.length;
		// A big space never quite stops trembling: when the clock sleeps, the stars rest too.
		if (!dragged && !growing && (quiet > 450 || elapsed > 10000)) { gsap.ticker.remove(frame); ticking = false; resting = !burst; }
	};
	const wake = () => { elapsed = quiet = 0; if (!ticking) { ticking = true; gsap.ticker.add(frame); } };
	/** Wakes the clock and the stars too: a star was moved, or stars came. */
	const stir = () => { resting = false; stillFor = 0; energy = 1; wake(); };
	paint();
	if (!still) wake();
	const onVisibility = () => { if (document.hidden) { gsap.ticker.remove(frame); ticking = false; } else if (!still) wake(); };
	document.addEventListener("visibilitychange", onVisibility);

	return {
		wake,
		stir,
		/** Whether stars of the whole space are still to arrive. */
		growing: () => whole && arriving < nodes.length,
		held: () => dragged,
		/** Picks a star up (null: lets it be). */
		hold(n) {
			if (n) burst?.progress(1);
			dragged = n;
		},
		/** Brings the held star to a point on screen. */
		carry(point) {
			stir();
			grip = point;
			const w = camera.toWorld(point.x, point.y);
			dragged.x = w.x;
			dragged.y = w.y;
		},
		/** Let go: it stops where it was dropped, no fling, and the threads draw it back into the group. */
		drop() {
			dragged.vx = dragged.vy = 0;
			stir();
			dragged = grip = null;
		},
		/** Plays the timelapse again from the first card. */
		replay() {
			timelapse();
			camera.glideTo(null);
			camera.snap();
			if (!still) stir();
		},
		stop() {
			cancelAnimationFrame(settling);
			gsap.ticker.remove(frame);
			document.removeEventListener("visibilitychange", onVisibility);
		},
	};
}
