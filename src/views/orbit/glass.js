// The glass shapes, the sky behind them and the small cards that circle them:
// what Same Orbit and the Orbits view of an Index are both drawn with.
import { typeIcon } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { shortName } from "../../models/on-this-day.js";
import { tileEl } from "../cards/card.js";

let made = 0;

/**
 * A shape in clear glass: its color thin in the middle, a bright rim and a light
 * from the top left. All drawn, with no blur of what is behind it: a blur on
 * something that moves is slow on phones.
 */
export function glassSvg(shape, cls = "") {
	const id = `gl${++made}`;
	const clip = shape.art.replace("fill-rule", "clip-rule");
	return `<svg class="glass-shape ${cls}" style="--shape:${shape.color}" viewBox="-5 -5 110 110" aria-hidden="true"><defs>
		<linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="1"><stop class="glass-shape__in" offset="0"/><stop class="glass-shape__mid" offset=".5"/><stop class="glass-shape__deep" offset="1"/></linearGradient>
		<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff" offset="0"/><stop stop-color="#fff" stop-opacity=".25" offset=".45"/><stop stop-color="#fff" stop-opacity=".8" offset="1"/></linearGradient>
		<radialGradient id="${id}c" cx=".32" cy=".2" r=".5"><stop stop-color="#fff" stop-opacity=".85" offset="0"/><stop stop-color="#fff" stop-opacity="0" offset="1"/></radialGradient>
		<clipPath id="${id}d">${clip}</clipPath></defs>
		<g fill="url(#${id}a)">${shape.art}</g>
		<g clip-path="url(#${id}d)"><rect width="100" height="100" fill="url(#${id}c)"/><g class="glass-shape__edge">${shape.art}</g></g>
		<g fill="none" stroke="url(#${id}b)" stroke-width="1.8">${shape.art}</g></svg>`;
}

/** The moving sky: slow clouds of color, and two layers of stars. Still for anyone who asked for less motion (CSS). */
export function skyEl() {
	const sky = document.createElement("div");
	sky.className = "sky";
	sky.setAttribute("aria-hidden", "true");
	sky.innerHTML = '<i class="sky__cloud"></i><i class="sky__cloud"></i><i class="sky__cloud"></i><i class="sky__stars"></i><i class="sky__stars"></i>';
	return sky;
}

/** A card's face as on the Cards page, made small. Only looked at: what holds it takes the taps. */
export function faceEl(note, cls = "") {
	const face = document.createElement("span");
	face.className = `orbit-face ${cls}`;
	face.inert = true;
	const tile = tileEl(note);
	// Nothing outside should take this copy for the card itself.
	tile.removeAttribute("data-id");
	tile.querySelector(".tile__on")?.remove();
	face.append(tile);
	return face;
}

/** A card as a planet: a button at its place on a ring, always upright while the ring turns. */
export function planetEl(note, place, { drawn = true } = {}) {
	const at = document.createElement("span");
	at.className = "planet";
	at.style.setProperty("--x", `${(place.r * Math.cos(place.a)).toFixed(1)}px`);
	at.style.setProperty("--y", `${(place.r * Math.sin(place.a)).toFixed(1)}px`);
	const b = document.createElement("button");
	b.type = "button";
	b.className = "planet__card";
	b.dataset.planet = note.id;
	const name = shortName(note);
	b.setAttribute("aria-label", name);
	b.title = name;
	if (drawn) b.append(faceEl(note));
	else b.innerHTML = typeIcon(cardType(note), "planet__kind");
	at.append(b);
	return at;
}

/** One turning ring. Farther ones take longer, like real orbits. */
export function ringEl(ring, r) {
	const el = document.createElement("div");
	el.className = "orbit-ring";
	el.style.setProperty("--turn", `${Math.round(90 + r * 0.45)}s`);
	if (ring % 2) el.classList.add("orbit-ring--back");
	const line = document.createElement("i");
	line.className = "orbit-ring__line";
	line.style.setProperty("--r", `${r}px`);
	el.append(line);
	return el;
}
