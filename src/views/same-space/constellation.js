// Same Space's constellation view: the card as a bright star in the middle,
// its nearest cards as small stars at their distance, and threads between
// them (to the middle, and between two neighbours close to each other too).
// The stars float and can be dragged; a dragged star pulls its threads and
// the stars on their other end. The sky behind is layers of clouds and stars
// that move at their own speeds (parallax). Names show on hover or a tap; a
// tap also focuses that star, and Recenter brings the whole map back.
import { SPACE_SHOWN } from "../../config/constants.js";
import { shortName } from "../../models/on-this-day.js";
import { noteByShort, rowFor } from "../../models/space-cache.js";
import { pairScores } from "../../services/space/index.js";
import { reduceMotion } from "../media-queries.js";

const SVG = "http://www.w3.org/2000/svg";
const R = 100; // the map's radius, in its own units
const NEAR_LINE = 0.55; // two neighbours this close get a line between them

const svgEl = (tag, attrs = {}) => {
	const el = document.createElementNS(SVG, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	return el;
};

/**
 * Where each star goes. `scores`: each neighbour's closeness to the middle
 * (0-1). `pairs`: closeness between neighbours (a square table, 0-1, or
 * null). Close to the middle sits near it; neighbours close to each other
 * drift together. Returns [{ x, y }], the middle first at 0, 0.
 */
export function layoutStars(scores, pairs) {
	const n = scores.length;
	const ring = (s) => R * (0.22 + 0.72 * (1 - s));
	const pos = scores.map((s, i) => {
		const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
		return { x: Math.cos(a) * ring(s), y: Math.sin(a) * ring(s) };
	});
	if (pairs) {
		for (let step = 0; step < 160; step++) {
			const t = 0.08 * (1 - step / 160);
			for (let i = 0; i < n; i++) {
				for (let j = i + 1; j < n; j++) {
					const dx = pos[j].x - pos[i].x;
					const dy = pos[j].y - pos[i].y;
					const d = Math.hypot(dx, dy) || 0.01;
					const want = R * (1.15 - pairs[i][j]);
					// Too close always pushes apart; far only pulls when they're alike.
					const f = d < 14 ? (d - 14) * 0.5 : pairs[i][j] > 0.35 ? (d - want) * 0.05 : 0;
					const mx = (dx / d) * f * t;
					const my = (dy / d) * f * t;
					pos[i].x += mx;
					pos[i].y += my;
					pos[j].x -= mx;
					pos[j].y -= my;
				}
			}
			// Each stays at its own distance from the middle.
			for (let i = 0; i < n; i++) {
				const d = Math.hypot(pos[i].x, pos[i].y) || 0.01;
				const k = ring(scores[i]) / d;
				pos[i].x *= k;
				pos[i].y *= k;
			}
		}
	}
	return [{ x: 0, y: 0 }, ...pos];
}

const FLOAT = 0.0035; // how hard the stars drift on their own
const DAMP = 0.86; // what is left of a star's speed each frame
const PUSH = 14; // stars closer than this push apart
// The sky: [how far it moves with the map (0 still, 1 with it), stars, smallest, largest].
const LAYERS = [
	[0.12, 220, 0.12, 0.35],
	[0.3, 120, 0.18, 0.5],
	[0.55, 60, 0.25, 0.7],
	[0.8, 26, 0.35, 0.9],
];
const CLOUDS = ["#9b6bff", "#6bd5ff", "#ff6bd5", "#4b5bff", "#6bffd5", "#ffb86b"];
const STAR_TINTS = ["#ffffff", "#ffffff", "#dfe8ff", "#fff3d6", "#ffe0f4", "#d6fff4"];

let open = null;

function close() {
	if (!open) return;
	const { el, onKey, back, stop } = open;
	open = null;
	stop();
	document.removeEventListener("keydown", onKey);
	el.classList.add("constellation--closing");
	setTimeout(() => el.remove(), reduceMotion.matches ? 0 : 300);
	if (back && back.isConnected) back.focus({ preventScroll: true });
}

/**
 * Opens the map for the card with short ID `id`. `onOpen(note)` opens a
 * card in the reader; `onHop(note)` makes it the new middle.
 */
export async function openConstellation(id, { images = false, onOpen, onHop } = {}) {
	close();
	const middle = noteByShort(id);
	const row = rowFor(id);
	if (!middle || !row) return;
	const list = ((images ? row.images : row.all) || []).filter((e) => noteByShort(e.to)).slice(0, SPACE_SHOWN);
	const ids = list.map((e) => e.to);
	let pairs = null;
	try {
		const got = await pairScores(ids);
		// The worker leaves out cards it has no numbers for: fit its table to ours.
		const at = new Map(got.ids.map((x, i) => [x, i]));
		pairs = ids.map((a) => ids.map((b) => (at.has(a) && at.has(b) ? got.scores[at.get(a)][at.get(b)] : 0)));
	} catch (_) {
		pairs = null; // the map still shows, from the distances to the middle alone
	}
	const start = layoutStars(
		list.map((e) => e.s / 100),
		pairs,
	);
	const still = reduceMotion.matches;

	const el = document.createElement("div");
	el.className = "constellation";
	el.setAttribute("role", "dialog");
	el.setAttribute("aria-modal", "true");
	el.setAttribute("aria-label", `Constellation of ${shortName(middle)}`);
	el.innerHTML = `
		<div class="constellation__sky" aria-hidden="true"></div>
		<header class="constellation__bar">
			<p class="constellation__title"><svg class="icon icon--16" aria-hidden="true"><use href="#i-orbit" /></svg><span></span></p>
			<div class="constellation__tools">
				<button class="constellation__tool" type="button" data-recenter aria-label="Recenter the map" title="Recenter"><svg class="icon icon--20" aria-hidden="true"><use href="#i-locate" /></svg></button>
				<button class="constellation__tool constellation__close" type="button" aria-label="Close the map"><svg class="icon icon--24"><use href="#i-x" /></svg></button>
			</div>
		</header>
		<p class="constellation__hint">Drag a star or the sky · pinch or scroll to zoom · tap a star</p>
		<div class="constellation__card" hidden>
			<p class="constellation__name"></p>
			<p class="constellation__why"></p>
			<div class="constellation__actions">
				<button class="btn btn--dark" type="button" data-star-open>Open</button>
				<button class="btn constellation__hop" type="button" data-star-hop><svg class="icon icon--16" aria-hidden="true"><use href="#i-galaxy" /></svg>Hop here</button>
			</div>
		</div>`;
	el.querySelector(".constellation__title span").textContent = shortName(middle);

	const svg = svgEl("svg", { class: "constellation__map", viewBox: `${-R * 1.25} ${-R * 1.25} ${R * 2.5} ${R * 2.5}`, role: "img", "aria-label": `${shortName(middle)} and ${list.length} cards near it` });

	// ---- the sky: clouds and stars in layers, the same for the same card ----
	let seed = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
	const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
	const pick = (arr) => arr[Math.floor(rand() * arr.length)];
	const defs = svgEl("defs");
	CLOUDS.forEach((c, i) => {
		const g = svgEl("radialGradient", { id: `cl-${i}` });
		g.append(svgEl("stop", { offset: "0%", "stop-color": c, "stop-opacity": "0.55" }), svgEl("stop", { offset: "55%", "stop-color": c, "stop-opacity": "0.14" }), svgEl("stop", { offset: "100%", "stop-color": c, "stop-opacity": "0" }));
		defs.append(g);
	});
	svg.append(defs);
	const sky = []; // [{ g, f }]
	const clouds = svgEl("g", { class: "constellation__clouds" });
	for (let i = 0; i < 9; i++) {
		clouds.append(svgEl("ellipse", { cx: ((rand() - 0.5) * R * 5).toFixed(1), cy: ((rand() - 0.5) * R * 5).toFixed(1), rx: (R * (0.6 + rand() * 0.9)).toFixed(1), ry: (R * (0.4 + rand() * 0.6)).toFixed(1), fill: `url(#cl-${i % CLOUDS.length})`, transform: `rotate(${Math.round(rand() * 180)})`, opacity: (0.35 + rand() * 0.4).toFixed(2) }));
	}
	svg.append(clouds);
	sky.push({ g: clouds, f: 0.05 });
	for (const [f, count, small, big] of LAYERS) {
		const layer = svgEl("g", { class: "constellation__dust" });
		const spread = R * (4 + f * 3);
		for (let i = 0; i < count; i++) {
			const c = svgEl("circle", { cx: ((rand() - 0.5) * spread * 2).toFixed(1), cy: ((rand() - 0.5) * spread * 2).toFixed(1), r: (small + rand() * (big - small)).toFixed(2), fill: pick(STAR_TINTS), opacity: (0.25 + f * 0.5 + rand() * 0.25).toFixed(2) });
			if (rand() < 0.18) {
				c.classList.add("constellation__twinkle");
				c.style.animationDelay = `${(rand() * -6).toFixed(2)}s`;
				c.style.animationDuration = `${(2.5 + rand() * 4).toFixed(2)}s`;
			}
			layer.append(c);
		}
		svg.append(layer);
		sky.push({ g: layer, f });
	}

	// ---- the stars, as things that move ----
	const world = svgEl("g", { class: "constellation__world" });
	const nodes = [middle, ...list.map((e) => noteByShort(e.to))].map((note, i) => ({
		note,
		sid: i ? list[i - 1].to : id,
		e: i ? list[i - 1] : null,
		x: start[i].x,
		y: start[i].y,
		vx: 0,
		vy: 0,
		size: i ? 0.9 + (list[i - 1].s / 100) * 1.3 : 2.6,
		phase: rand() * Math.PI * 2,
		speed: 0.6 + rand() * 0.8,
		g: null,
	}));
	// Each thread keeps the length it was laid out with: the map rests as it was drawn.
	const links = [];
	const addLink = (a, b, strength, near) => {
		const rest = Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y);
		links.push({ a, b, rest, strength, near, cx: (nodes[a].x + nodes[b].x) / 2, cy: (nodes[a].y + nodes[b].y) / 2 });
	};
	list.forEach((e, i) => addLink(0, i + 1, 0.4 + (e.s / 100) * 0.6, false));
	if (pairs)
		for (let i = 0; i < ids.length; i++)
			for (let j = i + 1; j < ids.length; j++) if (pairs[i][j] >= NEAR_LINE) addLink(i + 1, j + 1, 0.3 + (pairs[i][j] - NEAR_LINE), true);

	const threads = svgEl("g", { class: "constellation__lines" });
	for (const l of links) {
		const e = nodes[l.b].e;
		const op = l.near ? 0.25 + (l.strength - 0.3) * 1.6 : 0.18 + (e ? e.s / 100 : 0) * 0.45;
		l.base = svgEl("path", { class: `constellation__line${l.near ? " constellation__line--near" : ""}`, opacity: Math.min(0.85, op).toFixed(2) });
		l.pulse = svgEl("path", { class: `constellation__pulse${l.near ? " constellation__pulse--near" : ""}` });
		l.pulse.style.animationDelay = `${(rand() * -3).toFixed(2)}s`;
		threads.append(l.base, l.pulse);
	}
	world.append(threads);
	const stars = svgEl("g", { class: "constellation__stars" });
	nodes.forEach((n, i) => {
		const g = svgEl("g", { class: `constellation__star${i ? "" : " constellation__star--middle"}`, tabindex: "0", role: "button" });
		g.setAttribute("aria-label", shortName(n.note));
		g.style.setProperty("--i", String(i));
		g.dataset.star = String(i);
		const label = svgEl("text", { y: n.size + 2, class: "constellation__label" });
		label.textContent = shortName(n.note).slice(0, 28);
		g.append(svgEl("circle", { r: Math.max(n.size * 3.2, 5), class: "constellation__hit" }), svgEl("circle", { r: n.size * 2.2, class: "constellation__glow" }), svgEl("circle", { r: n.size, class: "constellation__dot" }), label);
		n.g = g;
		stars.append(g);
	});
	world.append(stars);
	svg.append(world);
	el.insertBefore(svg, el.querySelector(".constellation__hint"));
	document.body.append(el);

	// ---- the camera ----
	const view = { x: 0, y: 0, k: 1 };
	let aim = null; // where the camera glides to: { x, y, k }, or { node, k } to follow a star
	const fit = () => {
		let ext = 20;
		let cx = 0;
		let cy = 0;
		for (const n of nodes) {
			cx += n.x / nodes.length;
			cy += n.y / nodes.length;
		}
		for (const n of nodes) ext = Math.max(ext, Math.abs(n.x - cx) + 10, Math.abs(n.y - cy) + 10);
		const k = Math.min(1.8, Math.max(0.5, (R * 1.15) / ext));
		return { x: -cx * k, y: -cy * k, k };
	};
	const paintView = () => {
		world.setAttribute("transform", `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`);
		world.style.setProperty("--k", view.k.toFixed(3));
		for (const { g, f } of sky) g.setAttribute("transform", `translate(${(view.x * f).toFixed(2)} ${(view.y * f).toFixed(2)}) scale(${(1 + (view.k - 1) * f).toFixed(4)})`);
	};
	Object.assign(view, fit());
	const clampK = (k) => Math.min(4, Math.max(0.4, k));
	/** A point on screen, in the svg's own units. */
	const svgPoint = (cx, cy) => {
		const m = svg.getScreenCTM();
		return m ? new DOMPoint(cx, cy).matrixTransform(m.inverse()) : { x: 0, y: 0 };
	};
	const toWorld = (cx, cy) => {
		const p = svgPoint(cx, cy);
		return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
	};
	/** Zooms to `k`, keeping the point under (cx, cy) where it is. */
	const zoomAt = (k, cx, cy) => {
		const p = svgPoint(cx, cy);
		const w = { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
		view.k = clampK(k);
		view.x = p.x - w.x * view.k;
		view.y = p.y - w.y * view.k;
	};

	// ---- each frame: the stars float, threads pull, the camera glides ----
	let dragged = null;
	let raf = 0;
	let t = 0;
	const step = () => {
		t += 1;
		for (const l of links) {
			const a = nodes[l.a];
			const b = nodes[l.b];
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const d = Math.hypot(dx, dy) || 0.01;
			const f = (d - l.rest) * 0.012 * l.strength;
			const fx = (dx / d) * f;
			const fy = (dy / d) * f;
			a.vx += fx;
			a.vy += fy;
			b.vx -= fx;
			b.vy -= fy;
		}
		for (let i = 0; i < nodes.length; i++)
			for (let j = i + 1; j < nodes.length; j++) {
				const a = nodes[i];
				const b = nodes[j];
				const dx = b.x - a.x;
				const dy = b.y - a.y;
				const d = Math.hypot(dx, dy) || 0.01;
				if (d >= PUSH) continue;
				const f = (PUSH - d) * 0.02;
				a.vx -= (dx / d) * f;
				a.vy -= (dy / d) * f;
				b.vx += (dx / d) * f;
				b.vy += (dy / d) * f;
			}
		for (const n of nodes) {
			if (n === dragged) continue;
			if (!still) {
				n.vx += Math.cos(t * 0.011 * n.speed + n.phase) * FLOAT;
				n.vy += Math.sin(t * 0.009 * n.speed + n.phase * 1.3) * FLOAT;
			}
			// The middle keeps near the middle of the map.
			if (n === nodes[0]) {
				n.vx -= n.x * 0.004;
				n.vy -= n.y * 0.004;
			}
			n.vx *= DAMP;
			n.vy *= DAMP;
			n.x += n.vx;
			n.y += n.vy;
		}
	};
	const paintStars = () => {
		for (const n of nodes) n.g.setAttribute("transform", `translate(${n.x.toFixed(2)} ${n.y.toFixed(2)})`);
		for (const l of links) {
			const a = nodes[l.a];
			const b = nodes[l.b];
			// A thread is a little slack when its stars are closer than it is long,
			// and its middle lags behind them: it bends as it's pulled.
			const mx = (a.x + b.x) / 2;
			const my = (a.y + b.y) / 2;
			const d = Math.hypot(b.x - a.x, b.y - a.y) || 0.01;
			const slack = Math.sqrt(Math.max(0, l.rest * l.rest - d * d)) * 0.35;
			const tx = mx + (-(b.y - a.y) / d) * slack;
			const ty = my + ((b.x - a.x) / d) * slack;
			const ease = still ? 1 : 0.14;
			l.cx += (tx - l.cx) * ease;
			l.cy += (ty - l.cy) * ease;
			const path = `M${a.x.toFixed(2)} ${a.y.toFixed(2)}Q${(2 * l.cx - mx).toFixed(2)} ${(2 * l.cy - my).toFixed(2)} ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
			l.base.setAttribute("d", path);
			l.pulse.setAttribute("d", path);
		}
	};
	const frame = () => {
		raf = requestAnimationFrame(frame);
		if (document.hidden) return;
		step();
		if (aim) {
			const k = aim.k;
			const goal = aim.node ? { x: -aim.node.x * k, y: -aim.node.y * k, k } : aim;
			const ease = still ? 1 : 0.1;
			view.x += (goal.x - view.x) * ease;
			view.y += (goal.y - view.y) * ease;
			view.k += (goal.k - view.k) * ease;
			if (!aim.node && Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) + Math.abs(goal.k - view.k) * 50 < 0.05) aim = null;
		}
		paintStars();
		paintView();
	};
	paintStars();
	paintView();
	raf = requestAnimationFrame(frame);

	// ---- a star chosen: its name, a card, and the camera on it ----
	const card = el.querySelector(".constellation__card");
	let chosen = null;
	const unchoose = () => {
		chosen = null;
		card.hidden = true;
		el.classList.remove("constellation--focus");
		stars.querySelectorAll(".constellation__star--chosen, .constellation__star--lit").forEach((s) => s.classList.remove("constellation__star--chosen", "constellation__star--lit"));
		links.forEach((l) => (l.base.classList.remove("constellation__line--lit"), l.pulse.classList.remove("constellation__pulse--lit")));
		if (aim && aim.node) aim = null;
	};
	const choose = (i) => {
		unchoose();
		const n = nodes[i];
		if (!n) return;
		chosen = n;
		el.classList.add("constellation--focus");
		n.g.classList.add("constellation__star--chosen");
		for (const l of links) {
			if (l.a !== i && l.b !== i) continue;
			nodes[l.a === i ? l.b : l.a].g.classList.add("constellation__star--lit");
			l.base.classList.add("constellation__line--lit");
			l.pulse.classList.add("constellation__pulse--lit");
		}
		card.hidden = false;
		card.querySelector(".constellation__name").textContent = shortName(n.note);
		card.querySelector(".constellation__why").textContent = n.e ? `${n.e.s}% close` : "The middle of this map";
		card.querySelector("[data-star-hop]").hidden = n.note === middle;
		aim = { node: n, k: Math.max(view.k, 1.9) };
	};
	const recenter = () => {
		unchoose();
		aim = fit();
	};

	// ---- dragging, travelling and zooming ----
	const pointers = new Map();
	let press = null; // { star, x, y, moved }
	let pinch = null;
	svg.addEventListener("pointerdown", (e) => {
		svg.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
			dragged = null;
			press = null;
			return;
		}
		const s = e.target.closest("[data-star]");
		press = { star: s ? Number(s.dataset.star) : -1, x: e.clientX, y: e.clientY, moved: false };
	});
	svg.addEventListener("pointermove", (e) => {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		pointers.set(e.pointerId, now);
		if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			aim = null;
			zoomAt((pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
			return;
		}
		if (!press) return;
		if (!press.moved && Math.hypot(now.x - press.x, now.y - press.y) > 4) {
			press.moved = true;
			if (press.star >= 0) {
				dragged = nodes[press.star];
				el.classList.add("constellation--dragging");
			}
		}
		if (!press.moved) return;
		if (dragged) {
			const w = toWorld(now.x, now.y);
			dragged.vx = w.x - dragged.x;
			dragged.vy = w.y - dragged.y;
			dragged.x = w.x;
			dragged.y = w.y;
		} else {
			const m = svg.getScreenCTM();
			const per = m ? 1 / m.a : 1;
			aim = null;
			view.x += (now.x - last.x) * per;
			view.y += (now.y - last.y) * per;
		}
	});
	const up = (e) => {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (press && !press.moved && e.type === "pointerup") {
			if (press.star >= 0) choose(press.star);
			else if (chosen) unchoose();
		}
		if (dragged) {
			// Let go: it keeps a little of its speed, and the threads pull it home.
			dragged.vx *= 0.5;
			dragged.vy *= 0.5;
		}
		dragged = null;
		press = null;
		el.classList.remove("constellation--dragging");
	};
	svg.addEventListener("pointerup", up);
	svg.addEventListener("pointercancel", up);
	svg.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			aim = null;
			zoomAt(view.k * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
		},
		{ passive: false },
	);
	stars.addEventListener("keydown", (e) => {
		const s = e.target.closest("[data-star]");
		if (s && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			choose(Number(s.dataset.star));
		}
	});

	card.querySelector("[data-star-open]").addEventListener("click", () => {
		const n = chosen && chosen.note;
		close();
		if (n && onOpen) onOpen(n);
	});
	card.querySelector("[data-star-hop]").addEventListener("click", () => {
		const n = chosen && chosen.note;
		close();
		if (n && onHop) onHop(n);
	});
	el.querySelector("[data-recenter]").addEventListener("click", recenter);
	el.querySelector(".constellation__close").addEventListener("click", close);
	const onKey = (e) => {
		if (e.key !== "Escape") return;
		if (chosen) unchoose();
		else close();
	};
	document.addEventListener("keydown", onKey);
	open = { el, onKey, back: document.activeElement, stop: () => cancelAnimationFrame(raf) };
	requestAnimationFrame(() => el.classList.add("constellation--open"));
	el.querySelector(".constellation__close").focus({ preventScroll: true });
}
