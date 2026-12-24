// The color picker's loupe over the picture viewer: a ring on the spot, a drop
// of glass that shows it up close with an arrow on each side, and a pill with
// its value, X and a check. The hand is controllers/color-picker.js.
import { CELLS, placeLoupe } from "../models/color-loupe.js";
import { inkOn } from "../utils/palette.js";
import { viewer } from "./image-viewer.js";
import "../styles/components/color-loupe.css";

const LENS = 264; // the lens's own pixels: 24 to a square, sharp on any screen
const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const button = (cls, act, label, name) => `<button class="${cls}" type="button" data-loupe="${act}" aria-label="${label}" title="${label}">${icon(name)}</button>`;

/** Builds the loupe, not yet on the page. */
export function loupeEl() {
	const el = document.createElement("div");
	el.className = "loupe";
	el.setAttribute("role", "group");
	el.setAttribute("aria-label", "Pick a color");
	el.innerHTML = `<span class="loupe__ring"></span>
		<div class="loupe__box">
			<div class="loupe__pill">
				<span class="loupe__dot"></span><span class="loupe__hex"></span>
				${button("loupe__act", "cancel", "Cancel", "x")}${button("loupe__act loupe__act--main", "pick", "Pick this color", "check")}
			</div>
			<div class="loupe__drop">
				<canvas class="loupe__lens" width="${LENS}" height="${LENS}" aria-hidden="true"></canvas>
				${button("loupe__nudge loupe__nudge--up", "up", "Move up", "chevron-up")}
				${button("loupe__nudge loupe__nudge--left", "left", "Move left", "chevron-left")}
				${button("loupe__nudge loupe__nudge--right", "right", "Move right", "chevron-right")}
				${button("loupe__nudge loupe__nudge--down", "down", "Move down", "chevron-down")}
			</div>
		</div>
		<span class="sr-only" role="status"></span>`;
	return el;
}

/** Puts the loupe at (x, y), in the viewer's own pixels. */
export function moveLoupe(el, x, y) {
	const box = el.querySelector(".loupe__box");
	const { below, shift } = placeLoupe({ x, y, width: viewer.clientWidth, height: viewer.clientHeight, boxWidth: box.offsetWidth, boxHeight: box.offsetHeight });
	el.style.translate = `${x}px ${y}px`;
	el.style.setProperty("--shift", `${shift}px`);
	el.classList.toggle("loupe--below", below);
}

/** Draws the squares around the spot, `cells` being a small canvas with one pixel for each. */
export function drawLoupe(el, cells, hex) {
	const ctx = el.querySelector(".loupe__lens").getContext("2d");
	const size = LENS / CELLS;
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(cells, 0, 0, LENS, LENS);
	// Lines and the middle square in black or white, whichever shows on this color.
	const ink = inkOn(hex);
	ctx.strokeStyle = ink;
	ctx.globalAlpha = 0.14;
	ctx.lineWidth = 1;
	ctx.beginPath();
	for (let i = 1; i < CELLS; i++) {
		ctx.moveTo(i * size, 0);
		ctx.lineTo(i * size, LENS);
		ctx.moveTo(0, i * size);
		ctx.lineTo(LENS, i * size);
	}
	ctx.stroke();
	ctx.globalAlpha = 1;
	ctx.lineWidth = 4;
	const middle = ((CELLS - 1) / 2) * size;
	ctx.strokeRect(middle, middle, size, size);
	el.style.setProperty("--c", hex);
	el.querySelector(".loupe__hex").textContent = hex;
}

export const sayLoupe = (el, words) => (el.querySelector("[role=status]").textContent = words);
