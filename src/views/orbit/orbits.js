// The Orbits view: Indexes as glass shapes with their cards circling them. One map
// for both places it shows: an Index's page (one galaxy, open) and the list of
// Indexes (every galaxy, floating free, each opening as you fly in).
// It only draws and reports what was asked; controllers/index-orbits.js answers.
import "../../styles/pages/orbits.css";
import { shapeOf } from "../../config/orbit-shapes.js";
import { GALAXY, galaxyPlan, PLANET } from "../../models/orbit-map.js";
import { haptic } from "../../utils/haptics.js";
import { reduceMotion } from "../media-queries.js";
import { glassSvg, planetEl, ringEl, skyEl } from "./glass.js";
import { orbitCamera } from "./orbit-camera.js";

const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const make = (tag, cls, text) => {
	const el = document.createElement(tag);
	if (cls) el.className = cls;
	if (text !== undefined) el.textContent = text;
	return el;
};
const button = (cls, label) => {
	const b = make("button", cls);
	b.type = "button";
	b.setAttribute("aria-label", label);
	b.title = label;
	return b;
};

/** A galaxy's cards show their faces once they are at least this wide on screen; before that they are points of light. */
const FACE_FROM = 24;
const NEAREST = 3.2;
/** In the big sky a galaxy opens when it takes up this much of the map: one at a time, as its name goes to the foot. */
const OPENS_AT = 0.42;
const HOLD_MS = 380;

/**
 * `galaxies`: [{ index, words, x, y, cards: [note], moons: [{ index, words }] }].
 * `alone`: an Index's own page, where the one galaxy is always open.
 * `left`: where the camera was last time, and `keep(view)` to hold on to it.
 * `on`: { card(id), index(id), place(id, { x, y }) }.
 */
export function orbitsEl(galaxies, { label, alone = false, left = null, keep = () => {}, more = "", on }) {
	const map = make("div", `orbits${alone ? " orbits--alone" : ""}`);
	map.setAttribute("role", "group");
	map.setAttribute("aria-label", label);
	const world = make("div", "orbits__world");
	const stage = make("div", "orbits__stage");
	stage.append(world);
	map.append(skyEl(), stage);

	const stars = galaxies.map((g) => galaxyEl(g, alone));
	world.append(...stars.map((s) => s.el));
	let inside = alone ? stars[0] : null; // the galaxy flown into

	// ---- What shows ----------------------------------------------------------
	/** The middle of everything, and the zoom that shows it all. */
	const whole = () => {
		const { width, height } = camera.size;
		const reach = alone ? stars[0].plan.reach : GALAXY;
		const [xs, ys] = [stars.map((s) => s.g.x), stars.map((s) => s.g.y)];
		const [l, r, t, b] = [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...ys) - reach, Math.max(...ys) + reach];
		return { x: (l + r) / 2, y: (t + b) / 2, k: width ? Math.min(width / (r - l), height / (b - t)) : 1 };
	};
	const fitK = () => whole().k;
	/** All of it, but never smaller than `atLeast`: then the galaxy nearest the middle, not the gap between them. */
	const overview = (atLeast = 0) => {
		const w = whole();
		if (w.k >= atLeast || alone) return { x: w.x, y: w.y, k: Math.max(w.k, atLeast) };
		const from = (s) => Math.hypot(s.g.x - w.x, s.g.y - w.y);
		const near = stars.reduce((a, b) => (from(b) < from(a) ? b : a));
		return { x: near.g.x, y: near.g.y, k: atLeast };
	};
	const showAll = (atLeast) => {
		const o = overview(atLeast);
		camera.to(o.x, o.y, o.k);
	};
	const camera = orbitCamera({
		min: () => Math.min(0.5, fitK() * 0.8),
		max: alone ? NEAREST : 14,
		still: () => reduceMotion.matches,
		moved: (settled) => {
			const { x, y, k } = camera.view;
			world.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${k.toFixed(4)})`;
			// Names keep their size on screen, however far the sky is.
			world.style.setProperty("--flat", String(Math.min(2.4, 1 / k)));
			see();
			if (settled) keep({ x, y, k });
		},
	});

	/** Opens the galaxies near enough to show their cards, and puts away the ones left behind. */
	function see() {
		const { width, height } = camera.size;
		if (!width) return;
		const { x, y, k } = camera.view;
		let middle = null;
		for (const s of stars) {
			const [sx, sy] = [s.g.x * k + x, s.g.y * k + y];
			const reach = (alone ? s.plan.reach : GALAXY) * k;
			const seen = Math.abs(sx) < width / 2 + reach && Math.abs(sy) < height / 2 + reach;
			s.el.classList.toggle("galaxy--away", !seen);
			const near = alone || (seen && PLANET.w * s.scale * k >= FACE_FROM * 0.6 && reach > Math.min(width, height) * OPENS_AT);
			if (near) s.open(PLANET.w * s.scale * k >= FACE_FROM);
			else s.close();
			// Close up, the cards are what you came for: the shape stops growing and leaves them the room.
			if (near) s.el.style.setProperty("--core", (s.scale * Math.min(1, 1.35 / (k * s.scale))).toFixed(3));
			if (near && Math.hypot(sx, sy) < reach) middle = !middle || Math.hypot(sx, sy) < middle.d ? { s, d: Math.hypot(sx, sy) } : middle;
		}
		if (alone) return;
		if ((middle?.s || null) !== inside) {
			inside = middle?.s || null;
			drawFoot();
		}
	}

	const flyTo = (s) => camera.to(s.g.x, s.g.y, (Math.min(camera.size.width, camera.size.height) / 2 / GALAXY) * 0.98);
	const flyOut = () => showAll(0.45);

	// ---- The buttons over the map ----------------------------------------------
	const tools = make("div", "orbits__tools");
	const [nearer, farther, all] = [["plus", "Zoom in"], ["minus", "Zoom out"], ["galaxy", alone ? "Show all of it" : "Show every Index"]].map(([name, words]) => {
		const b = button("orbits__tool", words);
		b.innerHTML = name === "minus" ? '<svg class="icon icon--16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>' : icon(name);
		return b;
	});
	// A page put away and shown again may have been measured while it had no size.
	tools.addEventListener("click", () => measure(), true);
	nearer.addEventListener("click", () => camera.zoomBy(1.6));
	farther.addEventListener("click", () => camera.zoomBy(1 / 1.6));
	all.addEventListener("click", () => showAll());
	tools.append(nearer, farther, all);
	const foot = make("div", "orbits__foot");
	map.append(tools, foot);
	if (more) foot.append(make("p", "orbits__more", more));

	function drawFoot() {
		foot.replaceChildren();
		if (!inside) return;
		const back = button("orbits__back", "Back to every Index");
		back.innerHTML = icon("arrow-left");
		back.addEventListener("click", flyOut);
		const words = make("span", "orbits__words");
		words.append(make("strong", "", inside.g.index.name), make("small", "", inside.g.words));
		const go = make("button", "orbits__open", "Open");
		go.type = "button";
		go.setAttribute("aria-label", `Open ${inside.g.index.name}`);
		const { id } = inside.g.index;
		go.addEventListener("click", () => on.index(id));
		foot.append(back, words, go);
	}

	// ---- Hands -----------------------------------------------------------------
	const pointers = new Map();
	let press = null; // { x, y, moved, star, carry, timer }
	let pinch = null;
	let skipClick = false;
	const ofStar = (target) => stars.find((s) => s.core === target.closest?.(".galaxy__core"));
	const lift = () => {
		press.carry = press.star;
		press.moved = true;
		press.carry.el.classList.add("galaxy--held");
		haptic("press");
	};
	stage.addEventListener("pointerdown", (e) => {
		if (e.button > 0) return;
		measure();
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		camera.stop();
		skipClick = false;
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), k: camera.view.k };
			clearTimeout(press?.timer);
			drop(false);
			skipClick = true;
			return;
		}
		press = { x: e.clientX, y: e.clientY, moved: false, star: alone ? null : ofStar(e.target), mouse: e.pointerType === "mouse" };
		// A finger moves the sky; held still on a galaxy, it lifts it. A mouse picks it up at once.
		if (press.star && !press.mouse) press.timer = setTimeout(() => press && !press.moved && lift(), HOLD_MS);
	});
	stage.addEventListener("pointermove", (e) => {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		pointers.set(e.pointerId, now);
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			camera.pan((now.x - last.x) / 2, (now.y - last.y) / 2);
			return camera.zoomAt((pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
		}
		if (!press) return;
		if (!press.moved) {
			if (Math.hypot(now.x - press.x, now.y - press.y) < 6) return;
			clearTimeout(press.timer);
			press.moved = true;
			skipClick = true;
			// Held from here, not on the press: a captured pointer would take the click from the button under it.
			stage.setPointerCapture(e.pointerId);
			if (press.star && press.mouse) lift();
		}
		skipClick = true;
		if (!press.carry) return camera.pan(now.x - last.x, now.y - last.y);
		const s = press.carry;
		s.move(s.g.x + (now.x - last.x) / camera.view.k, s.g.y + (now.y - last.y) / camera.view.k);
	});
	function drop(save) {
		const s = press?.carry;
		clearTimeout(press?.timer);
		press = null;
		if (!s) return;
		s.el.classList.remove("galaxy--held");
		if (save) on.place(s.g.index.id, { x: s.g.x, y: s.g.y });
	}
	const up = (e) => {
		if (!pointers.delete(e.pointerId)) return;
		if (press?.carry) skipClick = true;
		if (pointers.size < 2) pinch = null;
		drop(true);
		keep({ ...camera.view });
	};
	stage.addEventListener("pointerup", up);
	stage.addEventListener("pointercancel", up);
	stage.addEventListener("lostpointercapture", up);
	stage.addEventListener("contextmenu", (e) => press?.star && e.preventDefault());
	stage.addEventListener("dragstart", (e) => e.preventDefault());
	stage.addEventListener("wheel", (e) => {
		e.preventDefault();
		measure();
		camera.zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0022)), e.clientX, e.clientY);
	}, { passive: false });
	// In the capture: a drag that ends on a card must not open it.
	stage.addEventListener("click", (e) => {
		if (skipClick && e.detail) {
			skipClick = false;
			e.stopPropagation();
			e.preventDefault();
		}
	}, true);
	stage.addEventListener("click", (e) => {
		const planet = e.target.closest("[data-planet]");
		if (planet) return on.card(planet.dataset.planet);
		const moon = e.target.closest("[data-moon]");
		if (moon) return on.index(moon.dataset.moon);
		const s = ofStar(e.target);
		if (!s) return;
		if (alone) return showAll();
		if (s === inside) on.index(s.g.index.id);
		else flyTo(s);
	});
	// Reached with Tab: brought into view, never nearer than now.
	stage.addEventListener("focusin", (e) => {
		if (!e.target.matches(":focus-visible")) return;
		measure();
		const box = e.target.getBoundingClientRect();
		const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
		const { left: l, top: t, width, height } = camera.size;
		if (cx > l + 40 && cx < l + width - 40 && cy > t + 40 && cy < t + height - 60) return;
		const at = camera.worldAt(cx, cy);
		camera.to(at.x, at.y, camera.view.k);
	});
	// The browser scrolls a focused button into view by itself, which would push the map aside.
	stage.addEventListener("scroll", () => stage.scrollTo(0, 0));

	const measure = () => {
		const { left: l, top, width, height } = stage.getBoundingClientRect();
		Object.assign(camera.size, { left: l, top, width, height });
	};
	let opened = false;
	const resize = new ResizeObserver(() => {
		if (!map.isConnected) return resize.disconnect();
		measure();
		if (!camera.size.width) return;
		if (opened) return see();
		opened = true;
		// Near enough to read: a big sky opens on its middle, and the rest is a zoom out away.
		const o = overview(alone ? 0.55 : 0.6);
		// The sky opens on closed galaxies, however few: their names show, and flying in is still to come.
		const k = Math.min(alone ? 1.5 : Math.min(1, ((OPENS_AT - 0.03) * Math.min(camera.size.width, camera.size.height)) / GALAXY), o.k);
		camera.set(left || { x: -o.x * k, y: -o.y * k, k });
	});
	resize.observe(stage);
	return map;
}

/** One Index in the sky: its shape and name, its cards as points of light, and its cards and sections once near. */
function galaxyEl(g, alone) {
	const plan = galaxyPlan(g.cards.length, g.moons.length);
	// In the big sky every galaxy takes the same room; what is inside is made to fit it.
	const scale = alone ? 1 : (GALAXY * 0.94) / plan.reach;
	const el = make("div", "galaxy");
	const put = () => (el.style.translate = `${g.x.toFixed(1)}px ${g.y.toFixed(1)}px`);
	put();
	const rings = make("div", "galaxy__rings");
	rings.style.scale = String(scale);
	const core = button("galaxy__core", `${g.index.name}, ${g.words}`);
	core.innerHTML = glassSvg(shapeOf(g.index));
	// Opened, its shape shrinks with its insides, so the first ring clears it.
	el.style.setProperty("--core", String(scale));
	el.append(rings, core);
	if (!alone) {
		const name = make("span", "galaxy__name");
		name.setAttribute("aria-hidden", "true");
		name.append(make("strong", "", g.index.name), make("small", "", g.words));
		el.append(lightsEl(g), name);
	} else core.tabIndex = -1;
	let drawn = "";
	return {
		g,
		el,
		core,
		plan,
		scale,
		move(x, y) {
			g.x = x;
			g.y = y;
			put();
		},
		open(faces) {
			const want = faces ? "faces" : "kinds";
			// Faces once drawn stay while it is open: zooming about must not draw them over and over.
			if (drawn === want || drawn === "faces") return;
			drawn = want;
			rings.replaceChildren(...insides(g, plan, faces));
			el.classList.add("galaxy--open");
		},
		close() {
			if (!drawn) return;
			drawn = "";
			rings.replaceChildren();
			el.classList.remove("galaxy--open");
		},
	};
}

/** The cards and sections on their rings. */
function insides(g, plan, faces) {
	const rings = new Map();
	const on = (place) => {
		if (!rings.has(place.ring)) rings.set(place.ring, ringEl(place.ring, place.r));
		return rings.get(place.ring);
	};
	g.cards.forEach((note, i) => on(plan.cardPlaces[i]).append(planetEl(note, plan.cardPlaces[i], { drawn: faces })));
	g.moons.forEach((m, i) => {
		const place = plan.moonPlaces[i];
		const at = make("span", "planet");
		at.style.setProperty("--x", `${(place.r * Math.cos(place.a)).toFixed(1)}px`);
		at.style.setProperty("--y", `${(place.r * Math.sin(place.a)).toFixed(1)}px`);
		const b = button("moon", `Open ${m.index.name}, ${m.words}`);
		b.dataset.moon = m.index.id;
		b.innerHTML = glassSvg(shapeOf(m.index));
		b.append(make("span", "moon__name", m.index.name));
		at.append(b);
		on(place).append(at);
	});
	return [...rings.values()];
}

/** From far away: a point of light for each card (as many as can be told apart) and a bigger one for each section. */
function lightsEl(g) {
	const n = Math.min(26, g.cards.length);
	const dots = [];
	for (let i = 0; i < n; i++) {
		const inner = i < 10 || n <= 10;
		const count = inner ? Math.min(10, n) : n - 10;
		const a = ((inner ? i : i - 10) / count) * 2 * Math.PI + (inner ? 0 : 0.4);
		const r = inner ? 74 : 98;
		dots.push(`<circle cx="${(r * Math.cos(a)).toFixed(1)}" cy="${(r * Math.sin(a)).toFixed(1)}" r="${3 + ((i * 7) % 3)}"/>`);
	}
	g.moons.slice(0, 8).forEach((m, i, all) => {
		const a = (i / all.length) * 2 * Math.PI + 0.9;
		dots.push(`<circle class="lights__moon" cx="${(122 * Math.cos(a)).toFixed(1)}" cy="${(122 * Math.sin(a)).toFixed(1)}" r="8" style="--shape:${shapeOf(m.index).color}"/>`);
	});
	const lights = make("div", "lights");
	lights.innerHTML = `<svg viewBox="-135 -135 270 270" aria-hidden="true" style="--shape:${shapeOf(g.index).color}"><circle class="lights__path" r="74"/>${n > 10 ? '<circle class="lights__path" r="98"/>' : ""}${dots.join("")}</svg>`;
	return lights;
}
