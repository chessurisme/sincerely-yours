// Draws the map as SVG: the circles, the threads between the stars, and the
// stars glowing in the colors of their cards' feelings.
import { spaceGroups, STAR_EDGE } from "../../models/constellation.js";
import { shortName } from "../../models/on-this-day.js";
import { SMALL } from "./map-data.js";

const SVG = "http://www.w3.org/2000/svg";
const R = 100; // the constellation's radius, in its own units
// The mood meter's colors, lightened for the night sky; a card with no feeling glows white.
const GLOW = { yellow: "#fcd34d", green: "#6ee7b7", blue: "#7dd3fc", red: "#fca5a5", "": "#d6dee8" };

const svgEl = (tag, attrs = {}) => {
	const el = document.createElementNS(SVG, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	return el;
};

/** The glow and the mesh gradient pool of each mood color, shared by every star. */
function gradients() {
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
	return defs;
}

/**
 * A star whose card has feelings in two or more colors is drawn in all of them
 * as a mesh gradient, slowly turning. Returns the fill for a star, made in
 * `defs` the first time a set of colors is asked for.
 */
function blends(defs, turning) {
	const mixes = new Set();
	return (n) => {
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
}

/** The circles the stars sit in: one around the constellation, or in the whole
 *  space one for each mood color, its stars inside it. */
function drawCircles(nodes, whole) {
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
	return { circles, spaceExtent };
}

/**
 * The threads. They are drawn as a few paths, not one each: threads of the same
 * kind and strength share a path. A thousand paths of their own, each faded
 * on its own, made every frame of the whole space paint a thousand layers
 * (60 ms a frame with 600 cards, worse with more). The lit threads of a
 * pointed-at star are drawn once more, brighter, on a path over them.
 */
function drawThreads(nodes, links) {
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
	let litLinks = [];
	let litD = "";
	let linesDirty = true;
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
	return {
		threads,
		paintLines,
		/** Lights these threads (a pointed-at star's), and no others. */
		light: (list) => {
			litLinks = list;
			paintLines();
		},
		/** Every thread is drawn again next time: stars came or went. */
		redraw: () => (linesDirty = true),
	};
}

function drawStar(n, i, { middle, whole, blend }) {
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
	const mix = blend(n);
	if (mix) {
		dot.style.fill = `url(#${mix})`;
		g.dataset.feelings = n.feelings.join(" ");
	}
	g.append(svgEl("circle", { r: Math.max(n.size / SMALL * 3.2, 5), class: "constellation__hit" }), svgEl("circle", { r: n.size * 4.2, class: "constellation__glow", fill: `url(#constellation-glow-${n.feeling || "none"})` }), dot, label);
	n.g = g;
	return g;
}

/** Draws the whole map. The stars' elements are kept on them, as `g`. */
export function drawMap({ nodes, links, middle, mapLabel }, { whole, still }) {
	const svg = svgEl("svg", { class: "constellation__map", viewBox: `${-R * 1.25} ${-R * 1.25} ${R * 2.5} ${R * 2.5}`, role: "group", tabindex: "0", "aria-label": mapLabel });
	const defs = gradients();
	svg.append(defs);
	const world = svgEl("g", { class: "constellation__world" });
	const { circles, spaceExtent } = drawCircles(nodes, whole);
	const { threads, paintLines, light, redraw } = drawThreads(nodes, links);
	// Each turning blend repaints every star that wears it on every frame, for as
	// long as the map is open: in a big whole space the blends hold still.
	const blend = blends(defs, !still && (!whole || nodes.length <= 300));
	const stars = svgEl("g", { class: "constellation__stars" });
	nodes.forEach((n, i) => stars.append(drawStar(n, i, { middle, whole, blend })));
	world.append(circles, threads, stars);
	svg.append(world);
	/** Puts the stars, then their threads, where they are now. `zoom`: the camera's. */
	const paintStars = (zoom) => {
		// A star is placed again only once it has moved about a fifth of a pixel on
		// screen: placing each one styles it again, and in a big space the far
		// stars tremble by less than that on every frame while one is held.
		const least = 0.06 / zoom;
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
	return { svg, world, stars, spaceExtent, paintStars, light, redraw };
}
