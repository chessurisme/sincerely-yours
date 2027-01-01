// Orbit, moving: its ring always turns slowly, its eyes wander and blink, and now and
// then it makes a move of its own (TIME: turns around, hops, hums, winks, sneezes…). While it thinks, its eyes
// follow the mouse. One clock drives every Orbit on the page, so drawing one again (a
// new mood, a new color) never makes its ring jump.
import { reduceMotion } from "../media-queries.js";
import { drawBehind, drawFace, drawFront, drawOrbit, humNotes, REST, sleepZs } from "./mascot.js";

const TAU = Math.PI * 2;
const TIME = { turn: 2800, ring: 4200, peek: 4400, hop: 1900, hum: 6400, wink: 1500, nod: 1700, sneeze: 2300, dizzy: 3400, stretch: 2900 }; // how long each move takes, in ms
// How fast the ring turns by itself, in rounds a second.
const PACE = { wait: 1 / 12, answer: 1 / 12, think: 1 / 3, rest: 1 / 24 };
const SMALL = 100; // px wide: under this (the button, the chat) it is drawn half as often, and nobody can tell
const SMALL_MS = 30;

const soft = (t) => (1 - Math.cos(Math.PI * t)) / 2; // starts and stops gently
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
/** A value that goes through [time, value] stops, smoothly. */
function path(stops, t) {
	for (let i = 1; i < stops.length; i++) {
		const [a, x] = stops[i - 1];
		const [b, y] = stops[i];
		if (t <= b) return x + (y - x) * ease((t - a) / (b - a));
	}
	return stops.at(-1)[1];
}

// The ring tips to the other side and back.
const sway = (t) => {
	const a = TAU * soft(t);
	return { roll: REST.roll * Math.cos(a), ry: REST.ry + 9 * Math.sin(a) ** 2 };
};
// Each move: how far along (0 to 1) in, a pose out. `more` is extra turning for the ring,
// always full rounds, and every tilt ends where it began, so a move starts and stops with
// no jump. `down` is how far Orbit has sunk, `hole` how open its hole is.
// `wide` and `tall` squash it from its foot, `tip` leans it (degrees), `alive` is for its eyes and mouth, `tune` how far along the notes it hums are.
const POSE = {
	turn: (t) => ({ turn: TAU * soft(t), more: TAU * soft(t), ...sway(t) }),
	ring: (t) => ({ more: TAU * 2 * soft(t), ...sway(t) }),
	peek: (t) => ({
		hole: path([[0, 0], [0.07, 1], [0.9, 1], [1, 0]], t),
		down: path([[0, 0], [0.05, -8], [0.17, 185], [0.27, 185], [0.36, 78], [0.62, 78], [0.67, 185], [0.74, 185], [0.81, -20], [0.88, 0], [1, 0]], t),
		turn: path([[0, 0], [0.38, 0], [0.45, -0.45], [0.48, -0.45], [0.56, 0.45], [0.59, 0.45], [0.64, 0], [1, 0]], t),
		// Leans the way it looks, then wiggles as it pops out.
		roll: path([[0, -13], [0.38, -13], [0.45, -24], [0.48, -24], [0.56, 6], [0.59, 6], [0.66, -13], [0.74, -13], [0.82, 2], [0.91, -18], [1, -13]], t),
		mood: t > 0.7 ? "answer" : "wait",
	}),
	// Two hops, squashed a little as it lands.
	hop: (t) => {
		const up = Math.abs(Math.sin(TAU * t));
		const flat = Math.sin(Math.PI * t) * Math.max(0, 1 - up * 3);
		return { down: -26 * up, wide: 1 + 0.1 * flat - 0.04 * up, tall: 1 - 0.13 * flat + 0.05 * up, mood: "answer" };
	},
	// Hums a tune: happy eyes, a small mouth that goes with it, notes floating up. It bobs, and never sways (Kyle).
	hum: (t) => ({ down: -3 * Math.sin(Math.PI * t) * (1 - Math.cos(TAU * 8 * t)), tune: t, mood: "answer", alive: { dx: 0, dy: 0, talk: 0.35 + 0.35 * Math.sin(TAU * 8 * t) } }),
	wink: (t) => ({ tip: path([[0, 0], [0.25, 9], [0.7, 9], [1, 0]], t), alive: { dx: 0, dy: 0, shut: 0, wink: path([[0, 0], [0.25, 0], [0.38, 1], [0.62, 1], [0.75, 0], [1, 0]], t), talk: 1 } }),
	nod: (t) => ({ down: 7 * Math.sin(Math.PI * t) * (1 - Math.cos(TAU * 2 * t)), tall: 1 - 0.03 * Math.sin(Math.PI * t) * (1 - Math.cos(TAU * 2 * t)), alive: { dx: 0, dy: 3 * Math.sin(Math.PI * t), talk: 0.8 } }),
	// Breathes in and in, then out at once.
	sneeze: (t) => ({
		tip: path([[0, 0], [0.2, -6], [0.3, -5], [0.5, -13], [0.58, 17], [0.72, 9], [1, 0]], t),
		down: path([[0, 0], [0.2, -4], [0.3, -3], [0.5, -10], [0.58, 9], [0.75, 0], [1, 0]], t),
		tall: path([[0, 1], [0.5, 1.07], [0.58, 0.88], [0.75, 1.02], [1, 1]], t),
		alive: { dx: 0, dy: -2, shut: t > 0.3 && t < 0.72 ? 1 : 0, talk: t > 0.5 && t < 0.66 ? 1 : 0 },
	}),
	// Its eyes go round and round.
	dizzy: (t) => {
		const far = Math.sin(Math.PI * t);
		return { alive: { dx: 5.5 * far * Math.cos(TAU * 4 * t), dy: 5 * far * Math.sin(TAU * 4 * t), talk: 0.3 } };
	},
	// A long yawn: up tall, eyes shut, then back with a small bounce.
	stretch: (t) => ({
		tall: path([[0, 1], [0.15, 0.95], [0.4, 1.12], [0.65, 1.12], [0.78, 0.95], [1, 1]], t),
		wide: path([[0, 1], [0.15, 1.04], [0.4, 0.93], [0.65, 0.93], [0.78, 1.04], [1, 1]], t),
		mood: t > 0.3 && t < 0.72 ? "rest" : "wait",
		alive: { dx: 0, dy: 0, shut: t > 0.15 && t < 0.3 ? 1 : 0, talk: t > 0.3 && t < 0.72 ? 2.4 : 0 },
	}),
};

// A number that holds still, then glides to a new one, every so many seconds. Same time in, same number out.
const dice = (n, k) => {
	const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
	return v - Math.floor(v);
};
const wander = (t, every, k) => {
	const n = Math.floor(t / every);
	const f = Math.min(1, ((t / every - n) * every) / 0.35);
	return dice(n - 1, k) + (dice(n, k) - dice(n - 1, k)) * soft(f);
};
const blink = (t) => {
	const a = t % 3.9;
	const again = Math.floor(t / 3.9) % 3 === 2 ? Math.abs(a - 0.45) : 1;
	return Math.max(0, 1 - Math.min(Math.abs(a - 0.1), again) / 0.1);
};
const ALIVE = {
	wait: (t) => ({ dx: 7 * wander(t, 2.3, 1) - 3.5, dy: 4 * wander(t, 2.3, 2) - 2, shut: blink(t), talk: wander(t, 1.7, 3) }),
	think: (t, gaze) => ({ ...(gaze || { dx: 5 * Math.sin(t * 1.3), dy: -4 - Math.cos(t * 2.6) }), shut: blink(t), lift: 2 + 2.5 * Math.sin(t * 2.1) }),
	answer: (t) => ({ dy: -Math.abs(Math.sin(t * 4)), talk: 0.5 + 0.5 * Math.sin(t * 9) * Math.cos(t * 2.3) }),
	rest: (t) => ({ dy: 0.8 * Math.sin(t * 1.5), talk: 0.5 + 0.5 * Math.sin(t * 1.5) }),
};

// ---- The mouse ----
// Where it is now; null on a touch screen, where the eyes wander by themselves instead.
let mouse = null;
const LOOK = 5.5; // how far the eyes move toward it
const LOOK_FAR = 260; // px from Orbit where they have moved all the way
const LOOK_PACE = 2.2; // slow: about a second to get there

function watchMouse() {
	window.addEventListener(
		"pointermove",
		(e) => {
			mouse = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : null;
			// Where a thinking Orbit is, read here and not while drawing; a few times a second is enough.
			for (const [host, it] of lives) {
				if (it.o.mood !== "think" || e.timeStamp - (it.boxAt || -1000) < 300) continue;
				it.box = host.getBoundingClientRect();
				it.boxAt = e.timeStamp;
			}
		},
		{ passive: true },
	);
}

/** The eyes, a little closer to where the mouse is. */
function look(it, dt) {
	if (!mouse || it.o.mood !== "think") return (it.gaze = null);
	const b = it.box;
	const [x, y] = [mouse.x - b.left - b.width / 2, mouse.y - b.top - b.height / 2];
	const far = Math.hypot(x, y) || 1;
	const reach = (LOOK * Math.min(1, far / LOOK_FAR)) / far;
	it.gaze ||= { dx: 0, dy: -3 };
	const k = Math.min(1, dt * LOOK_PACE);
	it.gaze.dx += (x * reach - it.gaze.dx) * k;
	it.gaze.dy += (y * reach - it.gaze.dy) * k;
	return it.gaze;
}

// ---- The clock ----

const lives = new Map(); // host element -> what is drawn in it
let spin = 0;
let lean = -0.253; // where the ring is in its slow rocking; a move tilts on top of it
let pace = PACE.wait;
let last = 0;
let going = false;
let seen = null;

/** Changes a part only when it looks different: a face holds still most of the time. */
function put(it, part, svg) {
	if (it.was[part] === svg) return;
	it.was[part] = svg;
	it.parts[part].innerHTML = svg;
}

function paint(it, now, dt) {
	const { o, move } = it;
	const calm = reduceMotion.matches;
	let pose = {};
	if (move) {
		move.start ??= now;
		const t = (now - move.start) / TIME[move.name];
		if (t >= 1) {
			it.move = null;
			it.quiet = now + 3000 + Math.random() * 4000;
		} else pose = POSE[move.name](t);
	}
	const p = { ...REST, ...pose, spin: spin + (pose.more || 0) };
	p.roll += 2 + 8 * Math.sin(lean);
	p.ry += 1.5 + 1.5 * Math.sin(lean * 2);
	const mood = pose.mood || o.mood;
	const sec = now / 1000;
	p.alive = calm ? null : pose.alive || ALIVE[mood](sec, look(it, dt));
	let down = pose.down || 0;
	if (mood === "answer" && !it.move) down = -7 * Math.abs(Math.sin(sec * 4)); // happy little hops
	// The round button's Orbit has no ring.
	if (!o.round) {
		put(it, "behind", drawBehind(o, p));
		put(it, "front", drawFront(o, p));
	}
	put(it, "face", drawFace(o, p, mood));
	if (o.mood === "rest") put(it, "air", sleepZs(sec));
	else if (it.parts.air) put(it, "air", pose.tune === undefined ? "" : humNotes(pose.tune));
	const hole = pose.hole || 0;
	const { wide = 1, tall = 1, tip = 0 } = pose;
	// Turned and squashed from its foot, so it stays standing where it is.
	const at = `translate(0 ${down.toFixed(1)})${tip ? ` rotate(${tip.toFixed(1)} 100 150)` : ""}${wide !== 1 || tall !== 1 ? ` translate(100 150) scale(${wide.toFixed(3)} ${tall.toFixed(3)}) translate(-100 -150)` : ""}`;
	if (at === it.at && hole === it.hole) return;
	it.at = at;
	it.hole = hole;
	it.parts.lift.setAttribute("transform", at);
	if (hole) it.parts.well.setAttribute("clip-path", `url(#${o.id}h)`);
	else it.parts.well.removeAttribute("clip-path");
	it.parts.shade?.setAttribute("rx", 50 + 42 * hole);
	it.parts.shade?.setAttribute("ry", 7 + 2 * hole);
	it.parts.shade?.setAttribute("opacity", 0.16 + 0.5 * hole);
}

function tick(now) {
	const dt = Math.min(0.05, (now - last) / 1000);
	last = now;
	let want = 0;
	for (const [host, it] of lives) {
		if (!host.isConnected) stopOrbit(host);
		else if (it.seen) want = Math.max(want, PACE[it.o.mood]);
	}
	// Nobody to see it, or less motion asked for: the clock stops until that changes.
	if (!want || reduceMotion.matches) {
		going = false;
		return;
	}
	pace += (want - pace) * Math.min(1, dt * 2); // speeds up and slows down bit by bit
	spin = (spin + TAU * pace * dt) % TAU;
	lean = (lean + TAU * 0.11 * Math.sqrt(pace / PACE.wait) * dt) % TAU;
	for (const it of lives.values()) {
		if (!it.seen || (it.box.width < SMALL && now - it.drawn < SMALL_MS)) continue;
		// A move of its own now and then; not while it thinks or sleeps.
		if (!it.move && now > it.quiet && (it.o.mood === "wait" || it.o.mood === "answer")) startMove(it);
		paint(it, now, Math.min(0.1, (now - it.drawn) / 1000));
		it.drawn = now;
	}
	requestAnimationFrame(tick);
}

function startMove(it) {
	const pick = Object.keys(TIME).filter((m) => m !== it.before && !(it.o.round && m === "ring"));
	it.before = pick[Math.floor(Math.random() * pick.length)];
	it.move = { name: it.before };
}

function wake() {
	if (going || reduceMotion.matches || ![...lives.values()].some((it) => it.seen)) return;
	going = true;
	last = performance.now();
	requestAnimationFrame(tick);
}

/**
 * Where Orbit is drawn: a shadow root, so a frame never makes the browser check the app's
 * own styles (their :has() rules look at the whole page again after every change in it).
 */
function roomIn(host) {
	const old = host.querySelector(".orbit-room");
	if (old) return old.shadowRoot;
	const room = document.createElement("span"); // a <button> can't hold a shadow root itself
	room.className = "orbit-room";
	room.style.cssText = "display:block;width:100%;height:100%";
	host.replaceChildren(room);
	return room.attachShadow({ mode: "open" });
}

/** Draws Orbit in `host` (again, for a new mood or look) and keeps it moving until it leaves the page. */
export function showOrbit(host, options) {
	if (!seen) {
		// Off the screen it holds still, and where it is comes from here, so no size is read while drawing.
		seen = new IntersectionObserver((entries) => {
			for (const e of entries) {
				const it = lives.get(e.target);
				if (it) Object.assign(it, { seen: e.isIntersecting, box: e.boundingClientRect });
			}
			wake();
		});
		reduceMotion.addEventListener("change", wake);
		watchMouse();
	}
	const old = lives.get(host);
	const { o, svg } = drawOrbit(options);
	const room = roomIn(host);
	room.innerHTML = `<style>.orbit{display:block;width:100%;height:100%}</style>${svg}`;
	const $ = (name) => room.querySelector(`.orbit__${name}`);
	const it = {
		o,
		parts: { behind: $("behind"), front: $("front"), face: $("face"), air: $("air"), lift: $("lift"), well: $("well"), shade: $("shade") },
		was: {},
		seen: old?.seen ?? false,
		box: old?.box || { left: 0, top: 0, width: 0, height: 0 },
		move: null,
		before: old?.before || "",
		quiet: performance.now() + 2500 + Math.random() * 1500,
		drawn: 0,
		gaze: null,
	};
	lives.set(host, it);
	if (old) {
		// The new drawing takes up the ring where the old one left it, before it is seen.
		if (it.seen && !reduceMotion.matches) paint(it, performance.now(), 0);
	} else seen.observe(host);
	wake();
}

export function stopOrbit(host) {
	lives.delete(host);
	seen?.unobserve(host);
}

/** A tap on Orbit: it makes one move, unless it is thinking, asleep or moving already. */
export function pokeOrbit(host) {
	const it = lives.get(host);
	if (it && !it.move && (it.o.mood === "wait" || it.o.mood === "answer")) startMove(it);
}
