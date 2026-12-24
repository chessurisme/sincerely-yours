// Same Space's map, in two views. The constellation: the card as a bright star
// in the middle, its nearest cards as small stars at their distance, and
// threads between them (to the middle, and between two neighbours close to
// each other too). The whole space: every placed card, each joined to its two
// closest, arriving oldest first like a timelapse of the library growing.
// Dragging a star pulls its neighbours through springs and repulsion. Each star
// glows in the mood-meter color of its card's feelings. GSAP drives entrances
// and a clock that sleeps once the map settles. The rail on the left switches
// views, zooms, recenters and replays the timelapse.
//
// This file opens and closes the map and wires its buttons and keys. Its parts:
// map-data.js (what shows), map-dialog.js, map-drawing.js (the SVG),
// map-camera.js, map-motion.js (each frame), map-choice.js (a chosen star) and
// map-hands.js (dragging and zooming).
import { gsap } from "gsap";
import "../../styles/components/constellation.css";
import { noteByShort, rowFor } from "../../models/space-cache.js";
import { reduceMotion } from "../media-queries.js";
import { mapCamera } from "./map-camera.js";
import { mapChoice } from "./map-choice.js";
import { constellationOf, wholeSpace } from "./map-data.js";
import { mapDialog } from "./map-dialog.js";
import { drawMap } from "./map-drawing.js";
import { wireHands } from "./map-hands.js";
import { mapMotion } from "./map-motion.js";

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

async function openMap(options) {
	const { whole } = options;
	const ticket = ++run;
	const data = whole ? wholeSpace() : await constellationOf(options);
	if (!data || ticket !== run) return;
	// Switching views keeps where focus goes back to when the map closes.
	const back = open?.back || document.activeElement;
	close({ quick: true });
	run = ticket;
	const still = reduceMotion.matches;

	const el = mapDialog(data, whole);
	const drawing = drawMap(data, { whole, still });
	const { svg, world, stars } = drawing;
	el.insertBefore(svg, el.querySelector(".constellation__hint"));
	document.body.append(el);
	const animations = gsap.context(() => {
		if (still) return;
		gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.3 });
		// Every star shows at once, as the burst below begins: no stagger.
		// clearProps hands opacity back to the stylesheet, which fades the stars a held one isn't joined to.
		if (!whole) gsap.from(stars.querySelectorAll(".constellation__star"), { opacity: 0, duration: 0.15, ease: "power1.out", clearProps: "opacity" });
	}, el);

	const summary = el.querySelector(".constellation__summary");
	const onSettling = (on) => {
		world.style.display = on ? "none" : "";
		if (on) svg.setAttribute("aria-busy", "true");
		else svg.removeAttribute("aria-busy");
		summary.textContent = on ? "Laying out your cards…" : data.summary;
	};
	const camera = mapCamera(drawing, data.nodes, { whole, still });
	const motion = mapMotion(data, drawing, camera, { whole, still, animations, onSettling });
	const choice = mapChoice(el, data, drawing, camera, motion, { whole, still, animations });
	wireHands(el, drawing, data.nodes, camera, motion, choice);
	const tools = wireButtons(el, options, camera, motion, choice);
	const onKey = keysOf(el, svg, tools, camera, choice);
	document.addEventListener("keydown", onKey, true);
	const observer = new ResizeObserver(() => {
		camera.resize();
		if (choice.chosen()) return;
		if (still || motion.growing()) camera.snap();
		else {
			camera.glideTo(camera.fit());
			motion.wake();
		}
	});
	observer.observe(svg);
	open = { el, onKey, back, stop: () => { motion.stop(); animations.kill(); observer.disconnect(); } };
	requestAnimationFrame(() => el.classList.add("constellation--open"));
	el.querySelector(whole ? '[data-view="space"]' : ".constellation__close").focus({ preventScroll: true });
}

/** The rail, the close button and the chosen star's buttons. Returns what the keys do too. */
function wireButtons(el, options, camera, motion, choice) {
	const { whole, onOpen, onHop } = options;
	const zoomBy = (factor) => {
		camera.zoomBy(factor);
		motion.wake();
	};
	const recenter = () => {
		choice.unchoose();
		camera.glideTo(camera.fit());
		motion.wake();
	};
	el.querySelector("[data-recenter]").addEventListener("click", recenter);
	el.querySelectorAll("[data-zoom]").forEach((b) => b.addEventListener("click", () => zoomBy(b.dataset.zoom === "in" ? 1.25 : 0.8)));
	el.querySelector("[data-replay]")?.addEventListener("click", () => {
		choice.unchoose();
		motion.replay();
	});
	el.querySelector('[data-view="space"]').addEventListener("click", () => { if (!whole) openSpace({ ...options, home: options.home || options.id }); });
	const homeOk = !!(options.home && rowFor(options.home) && noteByShort(options.home));
	const toConstellation = el.querySelector('[data-view="constellation"]');
	if (whole && !homeOk) toConstellation.disabled = true;
	toConstellation.addEventListener("click", () => { if (whole && homeOk) openConstellation(options.home, options); });
	el.querySelector(".constellation__close").addEventListener("click", () => close());

	el.querySelector("[data-star-open]").addEventListener("click", () => {
		const n = choice.chosen()?.note;
		close();
		if (n && onOpen) onOpen(n);
	});
	el.querySelector("[data-star-hop]").addEventListener("click", () => {
		const star = choice.chosen();
		if (!star) return;
		if (whole) { openConstellation(star.sid, { ...options, home: options.home }); return; }
		close();
		if (onHop) onHop(star.note);
	});
	return { zoomBy, recenter };
}

/** The keys: +, - and the arrows on the map, Tab kept in the dialog, Escape. */
function keysOf(el, svg, { zoomBy, recenter }, camera, choice) {
	return (e) => {
		if (e.target === svg) {
			if (["+", "=", "-"].includes(e.key)) { e.preventDefault(); zoomBy(e.key === "-" ? 0.8 : 1.25); }
			if (e.key === "0") recenter();
			if (e.key.startsWith("Arrow")) { e.preventDefault(); const distance = e.shiftKey ? 30 : 10; camera.shift(e.key === "ArrowLeft" ? distance : e.key === "ArrowRight" ? -distance : 0, e.key === "ArrowUp" ? distance : e.key === "ArrowDown" ? -distance : 0); camera.paint(); }
		}
		if (e.key === "Tab") {
			const items = [...el.querySelectorAll('button, [tabindex="0"]')].filter((n) => !n.disabled && !n.closest("[hidden]") && n.getClientRects().length);
			if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1)?.focus(); }
			else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0]?.focus(); }
		}
		if (e.key !== "Escape") return;
		e.preventDefault();
		e.stopImmediatePropagation();
		if (choice.chosen()) choice.unchoose();
		else close();
	};
}
