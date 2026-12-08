// Same Space's map, in two views. The constellation: the card as a bright star
// in the middle, its nearest cards as small stars at their distance, and
// threads between them (to the middle, and between two neighbours close to
// each other too). The whole space: every placed card, each joined to its two
// closest, arriving oldest first like a timelapse of the library growing.
// Dragging a star pulls its neighbours through springs and repulsion. Each star
// glows in the mood-meter color of its card's feelings. GSAP drives entrances
// and a clock that sleeps once the map settles. The rail on the left switches
// views, zooms, recenters and replays the timelapse.
import { SPACE_MATCH_MIN, SPACE_SHOWN } from "../../config/constants.js";
import { gsap } from "gsap";
import "../../styles/components/constellation.css";
import { arrivalSpot, feelingsOf, layoutStars, spaceGroups, spaceLinks, spaceRadius, STAR_EDGE, stepSpace, stepStars } from "../../models/constellation.js";
import { cardType } from "../../models/note.js";
import { TYPE_LABEL } from "../../models/card-types.js";
import { shortName } from "../../models/on-this-day.js";
import { cachedIds, noteByShort, rowFor } from "../../models/space-cache.js";
import { sitsOnCard } from "../../models/child-cards.js";
import { state } from "../../models/state.js";

// A note sitting on a card stays on its card: the map leaves it out (models/child-cards.js).
const onMap = (sid) => {
	const n = noteByShort(sid);
	return n && !sitsOnCard(state.notes, n) ? n : null;
};
import { entryWhy, resort } from "../../models/space-score.js";
import { cardMoodCues, isPictureCard } from "../../models/space.js";
import { MOOD_PHRASES, sharedMood } from "../../models/space-mood.js";
import { cardEmotions } from "../../models/feelings.js";
import { pairScores, relatedEntries } from "../../services/space/index.js";
import { LEANS, spaceView } from "../thread/space.js";
import { searchType } from "../thread/search.js";
import { reduceMotion } from "../media-queries.js";

const SVG = "http://www.w3.org/2000/svg";
const R = 100; // the constellation's radius, in its own units
const NEAR_LINE = 0.55; // two neighbours this close get a line between them
const SMALL = 0.6; // stars drawn at this share of their old size, as small as the recorded graph's
// The whole space fills in at about 6.5 stars a second, as the recording does at
// its true speed, and never takes longer than this, however many cards there are.
const ARRIVALS_PER_SECOND = 6.5;
const ARRIVALS_AT_MOST_MS = 40000;
// The mood meter's colors, lightened for the night sky; a card with no feeling glows white.
const GLOW = { yellow: "#fcd34d", green: "#6ee7b7", blue: "#7dd3fc", red: "#fca5a5", "": "#d6dee8" };

const svgEl = (tag, attrs = {}) => {
	const el = document.createElementNS(SVG, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	return el;
};
const icon = (name, size = 20) => `<svg class="icon icon--${size}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/**
 * Where each star goes. `scores`: each neighbour's closeness to the middle
 * (0-1). `pairs`: closeness between neighbours (a square table, 0-1, or
 * null). Close to the middle sits near it; neighbours close to each other
 * drift together. Returns [{ x, y }], the middle first at 0, 0.
 */
export { layoutStars };

let open = null;
let run = 0;
export const constellationOpen = () => !!open;
export { close as closeConstellation };

function close({ quick = false } = {}) {
	run++;
	if (!open) return;
	const { el, onKey, back, stop } = open;
	open = null;
	stop();
	document.removeEventListener("keydown", onKey, true);
	el.classList.add("constellation--closing");
	const fade = !quick && !reduceMotion.matches;
	if (fade) gsap.to(el, { opacity: 0, duration: 0.2 });
	setTimeout(() => el.remove(), fade ? 300 : 0);
	if (back && back.isConnected && !quick) back.focus({ preventScroll: true });
}

/**
 * Opens the constellation of the card with short ID `id`. `onOpen(note)` opens a
 * card in the reader; `onHop(note)` makes it the new middle.
 */
export function openConstellation(id, options = {}) {
	return openMap({ ...options, id, home: options.home || id, whole: false });
}

/** Opens the whole space: every placed card. `home`: the card the constellation view goes back to. */
export function openSpace(options = {}) {
	return openMap({ ...options, whole: true });
}

/** The constellation's stars and threads, or null when the card has no list. */
async function constellationOf({ id, images }) {
	const middle = noteByShort(id);
	const row = rowFor(id);
	if (!middle || !row) return null;
	const mix = LEANS[spaceView.lean] || LEANS.mix;
	const lean = spaceView.lean;
	const type = searchType();
	let list = resort((images ? row.images : row.all) || [], mix);
	try { const full = await relatedEntries(id, { mix, picturesOnly: images, types: type ? [type] : null }); if (Array.isArray(full)) list = full; } catch (_) { /* the saved list still works */ }
	list = list.filter((e) => e.s >= SPACE_MATCH_MIN && e.to !== id && onMap(e.to) && (!images || isPictureCard(noteByShort(e.to))) && (!type || cardType(noteByShort(e.to)) === type)).slice(0, SPACE_SHOWN);
	const ids = list.map((e) => e.to);
	let pairs = null;
	try {
		const got = await pairScores(ids, mix);
		// The worker leaves out cards it has no numbers for: fit its table to ours.
		const at = new Map(got.ids.map((x, i) => [x, i]));
		pairs = ids.map((a) => ids.map((b) => (at.has(a) && at.has(b) ? got.scores[at.get(a)][at.get(b)] : 0)));
	} catch (_) {
		pairs = null; // the map still shows, from the distances to the middle alone
	}
	if (lean !== spaceView.lean || type !== searchType()) return null;
	const start = layoutStars(list.map((e) => e.s / 100), pairs);
	const nodes = [middle, ...list.map((e) => noteByShort(e.to))].map((note, i) => ({
		note,
		sid: i ? list[i - 1].to : id,
		e: i ? list[i - 1] : null,
		x: start[i].x,
		y: start[i].y,
		vx: 0,
		vy: 0,
		mass: 1,
		size: i ? 1.8 + (list[i - 1].s / 100) * 1.3 : 4,
		shown: true,
		order: i,
		g: null,
	}));
	// Each thread keeps the length it was laid out with: the map rests as it was drawn.
	const links = [];
	const addLink = (a, b, strength, near) => links.push({ a, b, rest: Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y), strength, near });
	list.forEach((e, i) => addLink(0, i + 1, 0.4 + (e.s / 100) * 0.6, false));
	if (pairs) {
		const seen = new Set();
		for (let i = 0; i < ids.length; i++) {
			const near = pairs[i].map((score, j) => ({ score, j })).filter((p) => p.j !== i && p.score >= NEAR_LINE).sort((a, b) => b.score - a.score).slice(0, 3);
			for (const { score, j } of near) {
				const key = [i, j].sort((a, b) => a - b).join(":");
				if (seen.has(key)) continue;
				seen.add(key);
				addLink(i + 1, j + 1, 0.3 + score - NEAR_LINE, true);
			}
		}
	}
	for (const l of links) {
		const e = nodes[l.b].e;
		l.opacity = Math.min(0.85, l.near ? 0.25 + (l.strength - 0.3) * 1.6 : 0.18 + (e ? e.s / 100 : 0) * 0.45);
	}
	const lensWord = lean === "look" ? "of their look and feel" : lean === "color" ? "colors" : lean === "meaning" ? "ideas" : lean === "feeling" ? "of their atmosphere" : "connections";
	return {
		middle,
		mix,
		nodes,
		links,
		eyebrow: "YOUR CONNECTED CARDS",
		title: shortName(middle),
		label: `Constellation of ${shortName(middle)}`,
		mapLabel: `${shortName(middle)} and ${list.length} cards near it`,
		summary: list.length ? `${list.length} related cards · Closer stars share more ${lensWord}` : `No related ${type ? `${(TYPE_LABEL[type] || type).toLowerCase()} cards` : images ? "photos" : "cards"} yet. Try another type or lens in Same Space.`,
	};
}

/** Every placed card, oldest first, each joined to its two closest. */
function wholeSpace() {
	const rows = cachedIds().map(rowFor).filter((r) => r && onMap(r.id));
	const times = new Map(rows.map((r) => [r.id, Date.parse(noteByShort(r.id).createdAt) || 0]));
	rows.sort((a, b) => times.get(a.id) - times.get(b.id));
	const index = new Map(rows.map((r, i) => [r.id, i]));
	const links = spaceLinks(rows, index, SPACE_MATCH_MIN);
	for (const l of links) l.opacity = 0.12 + Math.min(1, l.s / 100) * 0.3;
	const degree = new Array(rows.length).fill(0);
	for (const l of links) { degree[l.a]++; degree[l.b]++; }
	const nodes = rows.map((r, i) => ({ note: noteByShort(r.id), sid: r.id, e: null, x: 0, y: 0, vx: 0, vy: 0, mass: 1 + Math.min(degree[i], 8) * 0.12, size: 1.6 + Math.min(degree[i], 6) * 0.2, shown: false, order: i, g: null }));
	return {
		middle: null,
		mix: LEANS.mix,
		nodes,
		links,
		eyebrow: "YOUR WHOLE SPACE",
		title: "All your cards",
		label: "Your whole space",
		mapLabel: `All ${nodes.length} placed cards`,
		summary: nodes.length ? `${nodes.length} cards · ${links.length} connections · oldest first` : "No cards are placed in Same Space yet.",
	};
}

async function openMap(options) {
	const { whole, onOpen, onHop } = options;
	const ticket = ++run;
	const data = whole ? wholeSpace() : await constellationOf(options);
	if (!data || ticket !== run) return;
	// Switching views keeps where focus goes back to when the map closes.
	const back = open?.back || document.activeElement;
	close({ quick: true });
	run = ticket;
	const { middle, mix, nodes, links } = data;
	const still = reduceMotion.matches;
	const homeOk = !!(options.home && rowFor(options.home) && noteByShort(options.home));

	const el = document.createElement("div");
	el.className = `constellation${whole ? " constellation--space" : ""}`;
	el.setAttribute("role", "dialog");
	el.setAttribute("aria-modal", "true");
	el.setAttribute("aria-label", data.label);
	el.innerHTML = `
		<header class="constellation__bar">
			<div class="constellation__heading">
				<p class="constellation__eyebrow"></p>
				<p class="constellation__title">${icon(whole ? "galaxy" : "orbit", 16)}<span></span></p>
			</div>
			<button class="constellation__tool constellation__close" type="button" aria-label="Close the map">${icon("x", 24)}</button>
		</header>
		<p class="constellation__summary"></p>
		<div class="constellation__rail" role="toolbar" aria-label="Map tools" aria-orientation="vertical">
			<button class="constellation__rail-btn" type="button" data-view="constellation" aria-pressed="${!whole}" aria-label="Constellation" title="Constellation">${icon("orbit")}</button>
			<button class="constellation__rail-btn" type="button" data-view="space" aria-pressed="${whole}" aria-label="Whole space" title="Whole space">${icon("galaxy")}</button>
			<span class="constellation__rail-sep" aria-hidden="true"></span>
			<button class="constellation__rail-btn" type="button" data-zoom="in" aria-label="Zoom in" title="Zoom in">${icon("zoom-in")}</button>
			<button class="constellation__rail-btn" type="button" data-zoom="out" aria-label="Zoom out" title="Zoom out">${icon("zoom-out")}</button>
			<button class="constellation__rail-btn" type="button" data-recenter aria-label="Recenter the map" title="Recenter">${icon("locate")}</button>
			${whole ? `<span class="constellation__rail-sep" aria-hidden="true"></span><button class="constellation__rail-btn" type="button" data-replay aria-label="Replay the timelapse" title="Replay">${icon("rotate-ccw")}</button>` : ""}
		</div>
		<p class="constellation__hint">Drag a star and feel its connections · drag the sky to move · scroll to zoom</p>
		<div class="constellation__card" hidden>
			<p class="constellation__name"></p>
			<p class="constellation__why"></p>
			<div class="constellation__actions">
				<button class="btn btn--dark" type="button" data-star-open>Open</button>
				<button class="btn constellation__hop" type="button" data-star-hop></button>
			</div>
		</div>`;
	el.querySelector(".constellation__eyebrow").textContent = data.eyebrow;
	el.querySelector(".constellation__title span").textContent = data.title;
	const summary = el.querySelector(".constellation__summary");
	summary.textContent = data.summary;
	el.querySelector("[data-star-hop]").innerHTML = whole ? `${icon("orbit", 16)}Its constellation` : `${icon("galaxy", 16)}Hop here`;
	const toConstellation = el.querySelector('[data-view="constellation"]');
	if (whole && !homeOk) toConstellation.disabled = true;

	const svg = svgEl("svg", { class: "constellation__map", viewBox: `${-R * 1.25} ${-R * 1.25} ${R * 2.5} ${R * 2.5}`, role: "group", tabindex: "0", "aria-label": data.mapLabel });
	// One soft glow and one mesh gradient pool per mood color, shared by every star.
	const defs = svgEl("defs");
	for (const [mood, color] of Object.entries(GLOW)) {
		const gradient = svgEl("radialGradient", { id: `constellation-glow-${mood || "none"}` });
		gradient.append(svgEl("stop", { offset: "0%", "stop-color": color, "stop-opacity": 0.55 }), svgEl("stop", { offset: "45%", "stop-color": color, "stop-opacity": 0.16 }), svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": 0 }));
		defs.append(gradient);
		if (mood) {
			const mesh = svgEl("radialGradient", { id: `constellation-mesh-${mood}` });
			mesh.append(svgEl("stop", { offset: "0%", "stop-color": color, "stop-opacity": 1 }), svgEl("stop", { offset: "48%", "stop-color": color, "stop-opacity": 0.65 }), svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": 0 }));
			defs.append(mesh);
		}
	}
	svg.append(defs);

	// ---- the stars and their threads ----
	const world = svgEl("g", { class: "constellation__world" });
	const connected = nodes.map(() => []);
	for (const l of links) {
		connected[l.a].push(l);
		connected[l.b].push(l);
	}
	for (const [i, n] of nodes.entries()) {
		if (!whole) {
			const degree = connected[i].length;
			n.mass = 1 + Math.min(degree, 8) * 0.12;
			if (n !== nodes[0]) n.size += Math.min(degree, 6) * 0.1;
		}
		n.size *= SMALL;
		n.feelings = feelingsOf(cardEmotions(n.note));
		n.feeling = n.feelings[0] || "";
	}
	// A star whose card has feelings in two or more colors is drawn in all of them
	// as a mesh gradient, slowly turning (one pattern for each set of colors).
	const mixes = new Set();
	// Each turning blend repaints every star that wears it on every frame, for as
	// long as the map is open: in a big whole space the blends hold still.
	const turning = !still && (!whole || nodes.length <= 300);
	const mixOf = (n) => {
		if (n.feelings.length < 2) return "";
		const id = `constellation-mix-${n.feelings.join("-")}`;
		if (mixes.has(id)) return id;
		mixes.add(id);
		const pattern = svgEl("pattern", { id, patternUnits: "objectBoundingBox", patternContentUnits: "objectBoundingBox", width: 1, height: 1 });
		pattern.append(svgEl("rect", { width: 1, height: 1, fill: GLOW[n.feelings[0]] }));
		const layer = svgEl("g");
		// Two colors weave across four quadrants; three or four sit evenly around the star.
		const spots = n.feelings.length === 2 ? [n.feelings[1], n.feelings[0], n.feelings[1], n.feelings[0]] : [...n.feelings.slice(1), n.feelings[0]];
		spots.forEach((c, i) => {
			const angle = (i / spots.length) * Math.PI * 2 - Math.PI / 4;
			const cx = (0.5 + Math.cos(angle) * 0.34).toFixed(3);
			const cy = (0.5 + Math.sin(angle) * 0.34).toFixed(3);
			layer.append(svgEl("circle", { cx, cy, r: 0.72, fill: `url(#constellation-mesh-${c})` }));
		});
		if (turning) layer.append(svgEl("animateTransform", { attributeName: "transform", type: "rotate", from: "0 0.5 0.5", to: "360 0.5 0.5", dur: "6s", repeatCount: "indefinite" }));
		pattern.append(layer);
		defs.append(pattern);
		return id;
	};
	// The circles the stars sit in: one around the constellation, or in the whole
	// space one for each mood color, its stars inside it.
	const circles = svgEl("g", { class: "constellation__circles", "aria-hidden": "true" });
	let spaceExtent = 0;
	if (whole) {
		const { groups, of, extent } = spaceGroups(nodes.map((n) => n.feeling));
		nodes.forEach((n, i) => { n.home = of[i]; });
		spaceExtent = extent;
		for (const g of groups) {
			const ring = svgEl("circle", { cx: g.x.toFixed(2), cy: g.y.toFixed(2), r: (g.r + 4).toFixed(2), class: "constellation__circle" });
			ring.style.setProperty("--node-color", GLOW[g.key]);
			circles.append(ring);
		}
	} else {
		circles.append(svgEl("circle", { cx: 0, cy: 0, r: STAR_EDGE + 8, class: "constellation__circle" }));
	}
	world.append(circles);
	// The threads are drawn as a few paths, not one each: threads of the same
	// kind and strength share a path. A thousand paths of their own, each faded
	// on its own, made every frame of the whole space paint a thousand layers
	// (60 ms a frame with 600 cards, worse with more). The lit threads of a
	// pointed-at star are drawn once more, brighter, on a path over them.
	const threads = svgEl("g", { class: "constellation__lines" });
	const bundles = new Map();
	for (const l of links) {
		const strength = Math.round(l.opacity * 20) / 20;
		const key = `${l.near ? "near" : "far"}:${strength}`;
		if (!bundles.has(key)) {
			const path = svgEl("path", { class: `constellation__line${l.near ? " constellation__line--near" : ""}`, "stroke-opacity": strength.toFixed(2) });
			bundles.set(key, { path, links: [] });
			threads.append(path);
		}
		bundles.get(key).links.push(l);
	}
	const litPath = svgEl("path", { class: "constellation__line constellation__line--lit" });
	threads.append(litPath);
	world.append(threads);
	let litLinks = [];
	let litD = "";
	let linesDirty = true;
	const stars = svgEl("g", { class: "constellation__stars" });
	nodes.forEach((n, i) => {
		const isMiddle = n.note === middle;
		const name = shortName(n.note);
		const g = svgEl("g", { class: `constellation__star${isMiddle ? " constellation__star--middle" : ""}${whole ? " is-waiting" : ""}`, tabindex: "0", role: "button" });
		g.setAttribute("aria-label", name);
		g.setAttribute("aria-pressed", "false");
		g.style.setProperty("--node-color", GLOW[n.feeling]);
		g.dataset.star = String(i);
		g.dataset.cardId = n.note.id;
		if (n.feeling) g.dataset.feeling = n.feeling;
		const label = svgEl("text", { y: n.size + 2, class: "constellation__label" });
		label.dataset.prominent = String(!whole && i < 5);
		label.textContent = name.slice(0, 28);
		// The hit stays as large as before, so a small star is still easy to grab.
		const dot = svgEl("circle", { r: n.size, class: "constellation__dot" });
		const mix = mixOf(n);
		if (mix) {
			dot.style.fill = `url(#${mix})`;
			g.dataset.feelings = n.feelings.join(" ");
		}
		g.append(svgEl("circle", { r: Math.max(n.size / SMALL * 3.2, 5), class: "constellation__hit" }), svgEl("circle", { r: n.size * 4.2, class: "constellation__glow", fill: `url(#constellation-glow-${n.feeling || "none"})` }), dot, label);
		n.g = g;
		stars.append(g);
	});
	world.append(stars);
	svg.append(world);
	el.insertBefore(svg, el.querySelector(".constellation__hint"));
	document.body.append(el);
	const animations = gsap.context(() => {
		if (still) return;
		gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.3 });
		// Every star shows at once, as the burst below begins: no stagger.
		// clearProps hands opacity back to the stylesheet, which fades the stars a held one isn't joined to.
		if (!whole) gsap.from(stars.querySelectorAll(".constellation__star"), { opacity: 0, duration: 0.15, ease: "power1.out", clearProps: "opacity" });
	}, el);

	// ---- the camera ----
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
	/** Zooms to `k`, keeping the point under (cx, cy) where it is. */
	const zoomAt = (k, cx, cy) => {
		const p = svgPoint(cx, cy);
		const w = { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
		view.k = clampK(k);
		view.x = p.x - w.x * view.k;
		view.y = p.y - w.y * view.k;
		paintView();
		wake();
	};

	// ---- each frame: the stars float, threads pull, the camera glides ----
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
		linesDirty = true;
		arriving = i + 1;
	};
	const timelapse = () => {
		for (const n of nodes) { n.shown = false; n.x = n.y = n.vx = n.vy = 0; n.g.classList.add("is-waiting"); n.g.classList.remove("is-arriving"); }
		linesDirty = true;
		arriving = 0;
		due = 1; // the first star shows at once
		if (!still || !nodes.length) return;
		// Prepare the static layout in short batches so the map stays responsive
		// while the stars settle out of view.
		cancelAnimationFrame(settling);
		world.style.display = "none";
		svg.setAttribute("aria-busy", "true");
		summary.textContent = "Laying out your cards…";
		let steps = 0;
		const settle = () => {
			const deadline = performance.now() + 8;
			while (arriving < nodes.length && performance.now() < deadline) arrive(arriving, true);
			while (arriving === nodes.length && steps < 300 && performance.now() < deadline) { step(); steps++; }
			if (steps < 300) { settling = requestAnimationFrame(settle); return; }
			settling = 0;
			Object.assign(view, fit());
			fitK = view.k;
			paintStars();
			paintView();
			world.style.removeProperty("display");
			svg.removeAttribute("aria-busy");
			summary.textContent = data.summary;
		};
		settling = requestAnimationFrame(settle);
	};
	if (whole) timelapse();
	else for (let i = 0; i < 150; i++) step();
	Object.assign(view, fit());
	fitK = view.k;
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
	const paintStars = () => {
		// A star is placed again only once it has moved about a fifth of a pixel on
		// screen: placing each one styles it again, and in a big space the far
		// stars tremble by less than that on every frame while one is held.
		const least = 0.06 / view.k;
		for (const n of nodes) {
			if (!n.shown) continue;
			n.movedOnScreen = n.paintedX === undefined || Math.abs(n.x - n.paintedX) > least || Math.abs(n.y - n.paintedY) > least;
			if (!n.movedOnScreen) continue;
			const x = n.x.toFixed(2), y = n.y.toFixed(2);
			n.paintedX = Number(x);
			n.paintedY = Number(y);
			n.g.setAttribute("transform", `translate(${x} ${y})`);
		}
		paintLines();
	};
	/** A path's d for these threads: each one whose two stars show, from star to star. */
	const segments = (list) => {
		let d = "";
		for (const l of list) {
			const a = nodes[l.a], b = nodes[l.b];
			if (a.shown && b.shown && a.paintedX !== undefined && b.paintedX !== undefined) d += `M${a.paintedX} ${a.paintedY}L${b.paintedX} ${b.paintedY}`;
		}
		return d;
	};
	const paintLines = () => {
		// Only a bundle with a thread whose star moved is drawn again.
		for (const bundle of bundles.values()) {
			if (!linesDirty && !bundle.links.some((l) => nodes[l.a].movedOnScreen || nodes[l.b].movedOnScreen)) continue;
			const d = segments(bundle.links);
			if (d !== bundle.d) bundle.path.setAttribute("d", (bundle.d = d));
		}
		const lit = segments(litLinks);
		if (lit !== litD) litPath.setAttribute("d", (litD = lit));
		linesDirty = false;
	};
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
		if (glide) {
			// Wheel zoom glides to its scale around the point it began at, so that
			// point stays under the cursor the whole way.
			view.k += (glide.k - view.k) * (1 - Math.pow(0.8, dt / 16.667));
			if (Math.abs(glide.k - view.k) < 0.0005) view.k = glide.k;
			view.x = glide.px - glide.wx * view.k;
			view.y = glide.py - glide.wy * view.k;
			const gliding = view.k !== glide.k;
			moving = moving || gliding;
			if (!gliding) glide = null;
		}
		if (dragged && grip) {
			// A held star stays under the pointer, even while the map zooms under it.
			const w = toWorld(grip.x, grip.y);
			dragged.x = w.x;
			dragged.y = w.y;
		}
		simulationTime = Math.min(50, simulationTime + dt);
		while (simulationTime >= 16.667) { if (!burst && !resting) energy = step(); simulationTime -= 16.667; }
		const growingNow = whole && arriving < nodes.length;
		stillFor = energy < 0.0005 && !dragged && !burst && !growingNow ? stillFor + dt : 0;
		if (stillFor > 450) resting = true;
		if (burst) moving = true;
		if (aim) {
			const k = aim.k;
			const goal = aim.node ? { x: -aim.node.x * k, y: -aim.node.y * k, k } : aim;
			const ease = still || Math.abs(goal.x - view.x) > 0.5 ? 1 : 1 - Math.pow(0.9, dt / 16.667);
			view.x += (goal.x - view.x) * ease;
			view.y += (goal.y - view.y) * ease;
			view.k += (goal.k - view.k) * ease;
			moving = moving || Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) + Math.abs(goal.k - view.k) * 50 > 0.05;
			if (!aim.node && !moving) aim = null;
		}
		paintStars(); paintView();
		quiet = energy < 0.0005 && !dragged && !moving ? quiet + dt : 0;
		// The timelapse keeps the clock going until the last star has arrived.
		const growing = whole && arriving < nodes.length;
		// A big space never quite stops trembling: when the clock sleeps, the stars rest too.
		if (!dragged && !growing && (quiet > 450 || elapsed > 10000)) { gsap.ticker.remove(frame); ticking = false; resting = !burst; }
	};
	const wake = () => { elapsed = quiet = 0; if (!ticking) { ticking = true; gsap.ticker.add(frame); } };
	/** Wakes the clock and the stars too: a star was moved, or stars came. */
	const stir = () => { resting = false; stillFor = 0; energy = 1; wake(); };
	paintStars(); paintView();
	if (!still) wake();

	// ---- a star chosen: its name, a card, and the camera on it ----
	const card = el.querySelector(".constellation__card");
	let chosen = null;
	let highlighted = null;
	const highlight = (index) => {
		if (index === highlighted) return;
		highlighted = index;
		el.classList.toggle("constellation--focus", index !== null);
		const neighbors = new Set([index]);
		litLinks = index === null ? [] : connected[index];
		for (const l of litLinks) { neighbors.add(l.a); neighbors.add(l.b); }
		paintLines();
		nodes.forEach((n, i) => { n.g.classList.toggle("constellation__star--chosen", i === index); n.g.classList.toggle("constellation__star--lit", neighbors.has(i)); });
	};
	const unchoose = () => {
		chosen?.g.setAttribute("aria-pressed", "false");
		chosen = null;
		card.hidden = true;
		highlight(null);
		if (aim && aim.node) aim = null;
	};
	const why = (n) => {
		if (whole) {
			const count = connected[n.order].length;
			const feelings = cardEmotions(n.note).slice(0, 2);
			const joined = `Joined to ${count} ${count === 1 ? "card" : "cards"}`;
			return feelings.length ? `Feels ${feelings.join(", ")} · ${joined}` : joined;
		}
		const words = { meaning: "Similar ideas", look: "Similar look & feel", color: "Shared colors", tags: "Shared tags", box: "Kept together", links: "Linked cards", time: "Saved around the same time" };
		const cues = sharedMood(cardMoodCues(middle), cardMoodCues(n.note));
		words.mood = cues.length ? MOOD_PHRASES[cues[0]] || `Shared feeling: ${cues[0]}` : "Similar atmosphere";
		const reasons = n.e?.parts ? entryWhy(n.e, mix).map((key) => words[key]) : [];
		return reasons.length ? reasons.join(" · ") : n.e ? "Related to the card you started from" : "The card you started from";
	};
	const choose = (i) => {
		unchoose();
		const n = nodes[i];
		if (!n || !n.shown) return;
		chosen = n;
		n.g.setAttribute("aria-pressed", "true");
		highlight(i);
		card.hidden = false;
		card.querySelector(".constellation__name").textContent = shortName(n.note);
		card.querySelector(".constellation__why").textContent = why(n);
		card.querySelector("[data-star-hop]").hidden = whole ? !rowFor(n.sid) : n.note === middle;
		glide = null; aim = { node: n, k: Math.max(view.k, whole ? fitK * 2.2 : 1.9) };
		if (!still) animations.add(() => gsap.fromTo(card, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.25 }));
		wake();
	};
	const recenter = () => {
		unchoose();
		glide = null; aim = fit();
		wake();
	};
	stars.addEventListener("pointermove", (e) => { const star = e.target.closest("[data-star]"); if (star && !dragged && !pointers.size && e.pointerType === "mouse") highlight(Number(star.dataset.star)); });
	stars.addEventListener("pointerleave", () => { if (!dragged) highlight(chosen ? nodes.indexOf(chosen) : null); });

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
			aim = glide = null;
			zoomAt((pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
			return;
		}
		if (!press) return;
		if (!press.moved && Math.hypot(now.x - press.x, now.y - press.y) > 4) {
			press.moved = true;
			if (press.star >= 0) {
				burst?.progress(1);
				dragged = nodes[press.star];
				el.classList.add("constellation--dragging");
				// The held star and its threads stay lit while the rest fade back.
				highlight(press.star);
			}
		}
		if (!press.moved) return;
		if (dragged) stir(); else wake();
		if (dragged) {
			grip = now;
			const w = toWorld(now.x, now.y);
			dragged.x = w.x;
			dragged.y = w.y;
		} else {
			const m = svg.getScreenCTM();
			const per = m ? 1 / m.a : 1;
			aim = glide = null;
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
			// Let go: it stops where it was dropped, no fling, and the threads
			// draw it back into the group; the faded stars come back up.
			dragged.vx = dragged.vy = 0;
			highlight(chosen ? nodes.indexOf(chosen) : null);
			stir();
		}
		dragged = null;
		grip = null;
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
			// Each notch adds to where the glide is headed, around the point under the cursor now.
			const p = svgPoint(e.clientX, e.clientY);
			const k = clampK((glide ? glide.k : view.k) * Math.exp(-e.deltaY * 0.0015));
			if (still) { zoomAt(k, e.clientX, e.clientY); return; }
			glide = { k, px: p.x, py: p.y, wx: (p.x - view.x) / view.k, wy: (p.y - view.y) / view.k };
			wake();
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
		if (!chosen) return;
		if (whole) { openConstellation(chosen.sid, { ...options, home: options.home }); return; }
		const n = chosen.note;
		close();
		if (n && onHop) onHop(n);
	});
	const zoomBy = (factor) => { glide = null; aim = { x: view.x, y: view.y, k: clampK(view.k * factor) }; wake(); };
	el.querySelector("[data-recenter]").addEventListener("click", recenter);
	el.querySelectorAll("[data-zoom]").forEach((b) => b.addEventListener("click", () => zoomBy(b.dataset.zoom === "in" ? 1.25 : 0.8)));
	el.querySelector("[data-replay]")?.addEventListener("click", () => { unchoose(); timelapse(); glide = null; aim = null; Object.assign(view, fit()); paintView(); if (!still) stir(); });
	el.querySelector('[data-view="space"]').addEventListener("click", () => { if (!whole) openSpace({ ...options, home: options.home || options.id }); });
	toConstellation.addEventListener("click", () => { if (whole && homeOk) openConstellation(options.home, options); });
	el.querySelector(".constellation__close").addEventListener("click", () => close());
	const onKey = (e) => {
		if (e.target === svg) {
			if (["+", "=", "-"].includes(e.key)) { e.preventDefault(); zoomBy(e.key === "-" ? 0.8 : 1.25); }
			if (e.key === "0") recenter();
			if (e.key.startsWith("Arrow")) { e.preventDefault(); aim = glide = null; const distance = e.shiftKey ? 30 : 10; view.x += e.key === "ArrowLeft" ? distance : e.key === "ArrowRight" ? -distance : 0; view.y += e.key === "ArrowUp" ? distance : e.key === "ArrowDown" ? -distance : 0; paintView(); }
		}
		if (e.key === "Tab") {
			const items = [...el.querySelectorAll('button, [tabindex="0"]')].filter((n) => !n.disabled && !n.closest("[hidden]") && n.getClientRects().length);
			if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1)?.focus(); }
			else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0]?.focus(); }
		}
		if (e.key !== "Escape") return;
		e.preventDefault();
		e.stopImmediatePropagation();
		if (chosen) unchoose();
		else close();
	};
	document.addEventListener("keydown", onKey, true);
	const observer = new ResizeObserver(() => {
		halfWidth = (125 * svg.clientWidth) / Math.max(1, svg.clientHeight);
		svg.setAttribute("viewBox", `${-halfWidth} -125 ${halfWidth * 2} 250`);
		fitK = fit().k;
		if (!chosen) {
			if (still || (whole && arriving < nodes.length)) { Object.assign(view, fit()); paintView(); }
			else { glide = null; aim = fit(); wake(); }
		}
	});
	observer.observe(svg);
	const onVisibility = () => { if (document.hidden) { gsap.ticker.remove(frame); ticking = false; } else if (!still) wake(); };
	document.addEventListener("visibilitychange", onVisibility);
	open = { el, onKey, back, stop: () => { cancelAnimationFrame(settling); gsap.ticker.remove(frame); animations.kill(); observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); } };
	requestAnimationFrame(() => el.classList.add("constellation--open"));
	el.querySelector(whole ? '[data-view="space"]' : ".constellation__close").focus({ preventScroll: true });
}
