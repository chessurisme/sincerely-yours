// Draws the map on one canvas: the circle, the threads between the stars, the
// stars glowing in the colors of their cards' feelings, and their names. As SVG,
// every star was four elements the browser styled and laid out again on each
// frame of a zoom; a canvas has none of that, however many cards there are.
import { STAR_EDGE, spaceRadius } from "../../models/constellation.js";
import { shortName } from "../../models/on-this-day.js";
import { SMALL } from "./map-data.js";

// The mood meter's colors, lightened for the night sky; a card with no feeling glows white.
const GLOW = { yellow: "#fcd34d", green: "#6ee7b7", blue: "#7dd3fc", red: "#fca5a5", "": "#d6dee8" };
const SKY = "#111820"; // the map's background, drawn around names so threads don't cross them
const FADE_MS = 300; // how long the rest takes to fade back when a star is pointed at
const ARRIVE_MS = 200;
const SPRITE = 128;

const clear = (hex, alpha) => hex + Math.round(alpha * 255).toString(16).padStart(2, "0");

function sprite(draw) {
	const el = document.createElement("canvas");
	el.width = el.height = SPRITE;
	draw(el.getContext("2d"), SPRITE / 2);
	return el;
}

/** A soft round light of `color`, from the middle out. `stops`: [[how far out, how strong]]. */
function light(ctx, x, y, r, color, stops) {
	const g = ctx.createRadialGradient(x, y, 0, x, y, r);
	for (const [at, alpha] of stops) g.addColorStop(at, clear(color, alpha));
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, SPRITE, SPRITE);
}

/** A star of several colors, blended as a mesh. Two colors weave across four quadrants; three or four sit evenly around it. */
function blend(feelings) {
	return sprite((ctx, half) => {
		ctx.beginPath();
		ctx.arc(half, half, half, 0, Math.PI * 2);
		ctx.clip();
		ctx.fillStyle = GLOW[feelings[0]];
		ctx.fillRect(0, 0, SPRITE, SPRITE);
		const spots = feelings.length === 2 ? [feelings[1], feelings[0], feelings[1], feelings[0]] : [...feelings.slice(1), feelings[0]];
		spots.forEach((c, i) => {
			const angle = (i / spots.length) * Math.PI * 2 - Math.PI / 4;
			light(ctx, half + Math.cos(angle) * 0.34 * SPRITE, half + Math.sin(angle) * 0.34 * SPRITE, 0.72 * SPRITE, GLOW[c], [[0, 1], [0.48, 0.65], [1, 0]]);
		});
	});
}

/** Threads of the same kind and strength, drawn together as one path. */
function bundlesOf(links) {
	const bundles = new Map();
	for (const l of links) {
		const strength = Math.round(l.opacity * 20) / 20;
		const key = `${l.near ? "near" : "far"}:${strength}`;
		if (!bundles.has(key)) bundles.set(key, { color: l.near ? "#89bdb5" : "#91a9bd", strength, links: [] });
		bundles.get(key).links.push(l);
	}
	return [...bundles.values()];
}

/** The stars as buttons no one sees: a canvas has nothing for Tab or a screen reader to land on. */
function starButtons(nodes) {
	const list = document.createElement("div");
	list.className = "sr-only";
	list.setAttribute("role", "group");
	list.setAttribute("aria-label", "Stars");
	nodes.forEach((n, i) => {
		const b = document.createElement("button");
		b.type = "button";
		b.dataset.star = String(i);
		b.dataset.cardId = n.note.id;
		b.setAttribute("aria-pressed", "false");
		b.textContent = shortName(n.note);
		b.hidden = !n.shown;
		n.button = b;
		list.append(b);
	});
	return list;
}

export function drawMap({ nodes, links, middle, mapLabel }, { whole, still }) {
	const canvas = document.createElement("canvas");
	canvas.className = "constellation__map";
	canvas.setAttribute("role", "group");
	canvas.setAttribute("aria-label", mapLabel);
	canvas.tabIndex = 0;
	const ctx = canvas.getContext("2d");
	const bundles = bundlesOf(links);
	const buttons = starButtons(nodes);
	const edge = (whole ? spaceRadius(nodes.length) : STAR_EDGE) + (whole ? 4 : 8);
	const glows = Object.fromEntries(Object.entries(GLOW).map(([mood, color]) => [mood, sprite((c, half) => light(c, half, half, half, color, [[0, 0.55], [0.45, 0.16], [1, 0]]))]));
	const blends = new Map();
	for (const n of nodes) {
		n.name = shortName(n.note).slice(0, 28);
		n.dim = 0; // 1: faded back, since another star is pointed at
		n.age = whole ? 0 : ARRIVE_MS;
		const mix = n.feelings.join("-");
		if (n.feelings.length > 1 && !blends.has(mix)) blends.set(mix, blend(n.feelings));
		n.blend = n.feelings.length > 1 ? blends.get(mix) : null;
	}
	// Stars of one color follow each other, so many share one fill.
	const byColor = [...nodes].sort((a, b) => a.feeling.localeCompare(b.feeling));
	let family = "sans-serif";
	let pointed = -1;
	let lit = null; // the pointed-at star and those joined to it
	let litLinks = [];
	let dim = 0; // how far the rest has faded, 0 to 1
	let turn = 0;

	const toward = (from, to, by) => (from < to ? Math.min(to, from + by) : Math.max(to, from - by));

	/** Moves the fades on by `dt`. True while one runs. */
	const step = (dt) => {
		turn = (turn + dt * ((Math.PI * 2) / 6000)) % (Math.PI * 2);
		const by = still ? 1 : dt / FADE_MS;
		const goal = lit ? 1 : 0;
		let moving = dim !== goal;
		dim = toward(dim, goal, by);
		for (const n of nodes) {
			const to = lit && !lit.has(n.order) ? 1 : 0;
			if (n.dim !== to) {
				n.dim = toward(n.dim, to, by);
				moving = true;
			}
			if (n.shown && n.age < ARRIVE_MS) {
				n.age = still ? ARRIVE_MS : n.age + dt;
				moving = true;
			}
		}
		return moving;
	};

	const trace = (list, w, h) => {
		ctx.beginPath();
		for (const l of list) {
			const a = nodes[l.a], b = nodes[l.b];
			if (!a.shown || !b.shown) continue;
			// Both ends past the same side of the screen: no part of it shows.
			if ((a.sx < 0 && b.sx < 0) || (a.sx > w && b.sx > w) || (a.sy < 0 && b.sy < 0) || (a.sy > h && b.sy > h)) continue;
			ctx.moveTo(a.sx, a.sy);
			ctx.lineTo(b.sx, b.sy);
		}
		ctx.stroke();
	};

	/** Whose name gets the room when two would overlap: the pointed-at star's, then the one with more threads. */
	const nameFirst = (a, b) => (b.order === pointed) - (a.order === pointed) || b.size - a.size || a.order - b.order;

	/** Draws everything where it is now, as `camera` sees it. */
	const paint = (camera) => {
		const { width: w, height: h, unit } = camera.screen;
		if (!w || !h) return;
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		const pw = Math.round(w * ratio), ph = Math.round(h * ratio);
		if (canvas.width !== pw || canvas.height !== ph) {
			canvas.width = pw;
			canvas.height = ph;
			family = getComputedStyle(canvas).fontFamily;
		}
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.globalAlpha = 1;
		ctx.clearRect(0, 0, w, h);
		const scale = camera.view.k * unit; // pixels to one of the map's units
		const ox = w / 2 + camera.view.x * unit, oy = h / 2 + camera.view.y * unit;
		for (const n of nodes) {
			n.sx = ox + n.x * scale;
			n.sy = oy + n.y * scale;
		}

		ctx.globalAlpha = 1 - dim * 0.6;
		ctx.beginPath();
		ctx.arc(ox, oy, edge * scale, 0, Math.PI * 2);
		ctx.fillStyle = "#d6dee80a";
		ctx.fill();
		// With the keyboard on the map, the circle brightens: an outline drew two lines across the sky.
		ctx.strokeStyle = canvas.matches(":focus-visible") ? "#d6dee899" : "#d6dee84d";
		ctx.lineWidth = 1;
		ctx.stroke();

		// Thinner while the map is small, so a big space reads as stars, not yarn.
		ctx.lineWidth = Math.min(0.8, Math.max(0.4, scale * 0.5));
		for (const b of bundles) {
			ctx.globalAlpha = b.strength + (0.04 - b.strength) * dim;
			ctx.strokeStyle = b.color;
			trace(b.links, w, h);
		}
		if (litLinks.length) {
			ctx.globalAlpha = 0.85;
			ctx.strokeStyle = "#9ed5d5";
			ctx.lineWidth = 1.3;
			trace(litLinks, w, h);
		}

		const seen = byColor.filter((n) => {
			const r = n.size * 5.7 * scale;
			return n.shown && n.sx > -r && n.sx < w + r && n.sy > -r && n.sy < h + r;
		});
		const alphaOf = (n) => (1 - n.dim * 0.72) * Math.min(1, n.age / ARRIVE_MS);
		for (const n of seen) {
			const r = n.size * 4.2 * scale * (n.order === pointed ? 1.35 : 1);
			ctx.globalAlpha = alphaOf(n);
			ctx.drawImage(glows[n.feeling], n.sx - r, n.sy - r, r * 2, r * 2);
		}
		// The dots, as few fills as their colors and fades allow.
		let run = "";
		const flush = () => {
			if (!run) return;
			ctx.fill();
			if (0.25 * scale > 0.3) ctx.stroke();
		};
		ctx.strokeStyle = "#ffffff66";
		ctx.lineWidth = 0.25 * scale;
		for (const n of seen) {
			const alpha = alphaOf(n);
			const key = `${n.feeling}:${alpha}`;
			if (key !== run) {
				flush();
				run = key;
				ctx.globalAlpha = alpha;
				ctx.fillStyle = GLOW[n.feeling];
				ctx.beginPath();
			}
			const r = n.size * scale;
			ctx.moveTo(n.sx + r, n.sy);
			ctx.arc(n.sx, n.sy, r, 0, Math.PI * 2);
		}
		flush();
		for (const n of seen) {
			if (!n.blend) continue;
			const r = n.size * scale;
			ctx.save();
			ctx.globalAlpha = alphaOf(n);
			ctx.translate(n.sx, n.sy);
			ctx.rotate(turn);
			ctx.drawImage(n.blend, -r, -r, r * 2, r * 2);
			ctx.restore();
		}
		const heart = middle && nodes[0];
		if (heart) {
			ctx.globalAlpha = alphaOf(heart);
			ctx.strokeStyle = "#fff";
			ctx.lineWidth = 0.6 * scale;
			ctx.beginPath();
			ctx.arc(heart.sx, heart.sy, heart.size * scale, 0, Math.PI * 2);
			ctx.stroke();
		}

		// The names keep their size on screen, whatever the zoom.
		const { near, far } = camera.names();
		ctx.font = `450 ${(5.5 * unit).toFixed(1)}px ${family}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "top";
		ctx.lineJoin = "round";
		ctx.lineWidth = 2 * unit;
		ctx.strokeStyle = SKY;
		const placed = [];
		for (const n of seen.sort(nameFirst)) {
			const strength = n.order === pointed ? 1 : n === heart ? 0.9 : !whole && n.order < 5 ? 0.75 * near : 0.6 * far;
			const alpha = strength * alphaOf(n);
			if (alpha < 0.01) continue;
			const y = n.sy + (n.size + 2) * scale;
			if (y > h) continue;
			if (n.nameFont !== ctx.font) {
				n.nameFont = ctx.font;
				n.nameHalf = ctx.measureText(n.name).width / 2;
			}
			// A name that would lie on another one waits until there is room, further in.
			if (placed.some((p) => Math.abs(p.x - n.sx) < p.half + n.nameHalf + 6 && Math.abs(p.y - y) < 6.5 * unit)) continue;
			placed.push({ x: n.sx, y, half: n.nameHalf });
			ctx.globalAlpha = alpha;
			ctx.fillStyle = n === heart ? "#f0d8b2" : "#bdcad8";
			ctx.strokeText(n.name, n.sx, y);
			ctx.fillText(n.name, n.sx, y);
		}
	};

	return {
		canvas,
		buttons,
		step,
		paint,
		/** Whether a star of several colors is turning, so the clock must go on. In a big whole space they hold still. */
		turning: !still && blends.size > 0 && (!whole || nodes.length <= 300),
		/** A star arrives, or (`on` false) waits unseen again. */
		show(n, on, quietly = false) {
			n.shown = on;
			n.age = quietly ? ARRIVE_MS : 0;
			n.button.hidden = !on;
		},
		/** Lights a star, its threads and those it is joined to, and fades the rest. -1: none. */
		point(index, threads = []) {
			pointed = index;
			litLinks = threads;
			lit = index < 0 ? null : new Set([index, ...threads.flatMap((l) => [l.a, l.b])]);
		},
		/** The number of the star under a point of the canvas, or -1. A small star is still easy to grab. */
		starAt(x, y, camera) {
			const scale = camera.view.k * camera.screen.unit;
			let best = -1;
			let closest = Infinity;
			for (const n of nodes) {
				if (!n.shown) continue;
				const d = Math.hypot(n.x * scale + camera.screen.width / 2 + camera.view.x * camera.screen.unit - x, n.y * scale + camera.screen.height / 2 + camera.view.y * camera.screen.unit - y);
				if (d < closest && d <= Math.max((n.size / SMALL) * 3.2, 5) * scale) {
					closest = d;
					best = n.order;
				}
			}
			return best;
		},
	};
}
