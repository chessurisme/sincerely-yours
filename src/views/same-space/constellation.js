// Same Space's constellation view: the card as a bright star in the middle,
// its nearest cards as smaller stars at their distance, and thin lines for
// the threads between them (to the middle, and between two neighbours that
// are close to each other too). Drag to travel, pinch or scroll to zoom, tap
// a star to see its name, open it or hop there.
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

let open = null;

function close() {
	if (!open) return;
	const { el, onKey, back } = open;
	open = null;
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
	const pos = layoutStars(
		list.map((e) => e.s / 100),
		pairs,
	);

	const el = document.createElement("div");
	el.className = "constellation";
	el.setAttribute("role", "dialog");
	el.setAttribute("aria-modal", "true");
	el.setAttribute("aria-label", `Constellation of ${shortName(middle)}`);
	el.innerHTML = `
		<div class="constellation__sky" aria-hidden="true"></div>
		<header class="constellation__bar">
			<p class="constellation__title"><svg class="icon icon--16" aria-hidden="true"><use href="#i-orbit" /></svg><span></span></p>
			<button class="constellation__close" type="button" aria-label="Close the map"><svg class="icon icon--24"><use href="#i-x" /></svg></button>
		</header>
		<p class="constellation__hint">Drag to travel · pinch or scroll to zoom · tap a star</p>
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
	const world = svgEl("g");
	// Dust: tiny far stars, always in the same places for the same card.
	let seed = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
	const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
	const dust = svgEl("g", { class: "constellation__dust" });
	for (let i = 0; i < 140; i++) dust.append(svgEl("circle", { cx: (rand() - 0.5) * R * 4, cy: (rand() - 0.5) * R * 4, r: rand() * 0.6 + 0.15, opacity: (rand() * 0.6 + 0.2).toFixed(2) }));
	world.append(dust);
	const lines = svgEl("g", { class: "constellation__lines" });
	list.forEach((e, i) => lines.append(svgEl("line", { x1: 0, y1: 0, x2: pos[i + 1].x, y2: pos[i + 1].y, class: "constellation__line", opacity: (0.15 + (e.s / 100) * 0.5).toFixed(2) })));
	if (pairs)
		for (let i = 0; i < ids.length; i++)
			for (let j = i + 1; j < ids.length; j++)
				if (pairs[i][j] >= NEAR_LINE) lines.append(svgEl("line", { x1: pos[i + 1].x, y1: pos[i + 1].y, x2: pos[j + 1].x, y2: pos[j + 1].y, class: "constellation__line constellation__line--near", opacity: ((pairs[i][j] - NEAR_LINE) * 1.6 + 0.25).toFixed(2) }));
	world.append(lines);
	const stars = svgEl("g", { class: "constellation__stars" });
	const addStar = (note, p, size, i, e) => {
		const g = svgEl("g", { class: `constellation__star${i < 0 ? " constellation__star--middle" : ""}`, transform: `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`, tabindex: "0", role: "button" });
		g.setAttribute("aria-label", shortName(note));
		g.style.setProperty("--i", String(Math.max(0, i)));
		g.append(svgEl("circle", { r: size * 2.6, class: "constellation__glow" }), svgEl("circle", { r: size, class: "constellation__dot" }));
		const label = svgEl("text", { y: size + 6, class: "constellation__label" });
		label.textContent = shortName(note).slice(0, 22);
		g.append(label);
		g.dataset.star = shortIdOf(note, e);
		stars.append(g);
	};
	const shortIdOf = (note, e) => (e ? e.to : id);
	addStar(middle, pos[0], 5.5, -1, null);
	list.forEach((e, i) => addStar(noteByShort(e.to), pos[i + 1], 1.6 + (e.s / 100) * 2.8, i, e));
	world.append(stars);
	svg.append(world);
	el.insertBefore(svg, el.querySelector(".constellation__hint"));
	document.body.append(el);

	// ---- travel and zoom ----
	let view = { x: 0, y: 0, k: 1 };
	const apply = () => world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
	const unitsPerPx = () => (R * 2.5) / Math.min(svg.clientWidth || 1, svg.clientHeight || 1);
	const pointers = new Map();
	let pinch = null;
	let moved = false;
	svg.addEventListener("pointerdown", (e) => {
		svg.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		moved = false;
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
		}
	});
	svg.addEventListener("pointermove", (e) => {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const now = { x: e.clientX, y: e.clientY };
		pointers.set(e.pointerId, now);
		if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			view.k = Math.min(4, Math.max(0.5, (pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
			moved = true;
		} else if (pointers.size === 1) {
			const dx = now.x - last.x;
			const dy = now.y - last.y;
			if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
			view.x += dx * unitsPerPx();
			view.y += dy * unitsPerPx();
		}
		apply();
	});
	const up = (e) => {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
	};
	svg.addEventListener("pointerup", up);
	svg.addEventListener("pointercancel", up);
	svg.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			view.k = Math.min(4, Math.max(0.5, view.k * (e.deltaY > 0 ? 0.9 : 1.1)));
			apply();
		},
		{ passive: false },
	);

	// ---- a star tapped ----
	const card = el.querySelector(".constellation__card");
	let chosen = null;
	const choose = (starEl) => {
		stars.querySelectorAll(".constellation__star--chosen").forEach((s) => s.classList.remove("constellation__star--chosen"));
		const sid = starEl.dataset.star;
		const note = noteByShort(sid);
		if (!note) return;
		chosen = note;
		starEl.classList.add("constellation__star--chosen");
		card.hidden = false;
		card.querySelector(".constellation__name").textContent = shortName(note);
		const e = list.find((x) => x.to === sid);
		card.querySelector(".constellation__why").textContent = e ? `${e.s}% close` : "The middle of this map";
		card.querySelector("[data-star-hop]").hidden = note === middle;
	};
	stars.addEventListener("click", (e) => {
		const s = e.target.closest("[data-star]");
		if (s && !moved) choose(s);
	});
	stars.addEventListener("keydown", (e) => {
		const s = e.target.closest("[data-star]");
		if (s && (e.key === "Enter" || e.key === " ")) {
			e.preventDefault();
			choose(s);
		}
	});
	card.querySelector("[data-star-open]").addEventListener("click", () => {
		const n = chosen;
		close();
		if (n && onOpen) onOpen(n);
	});
	card.querySelector("[data-star-hop]").addEventListener("click", () => {
		const n = chosen;
		close();
		if (n && onHop) onHop(n);
	});
	el.querySelector(".constellation__close").addEventListener("click", close);
	const onKey = (e) => {
		if (e.key === "Escape") close();
	};
	document.addEventListener("keydown", onKey);
	open = { el, onKey, back: document.activeElement };
	requestAnimationFrame(() => el.classList.add("constellation--open"));
	el.querySelector(".constellation__close").focus({ preventScroll: true });
}
