// Settings > Orbit: Orbit as it looks now, and the looks, colors and extras to pick from.
import { COLORS, EXTRA_COLORS, EXTRAS, extraColorOf, LOOKS, orbitFace } from "../../models/orbit.js";
import { showOrbit } from "../orbit/alive.js";
import { drawOrbit } from "../orbit/mascot.js";

const GROUPS = [
	{ key: "look", label: "Looks", list: LOOKS, draws: true },
	{ key: "color", label: "Color", list: COLORS },
	{ key: "extra", label: "Extra", list: EXTRAS, draws: true },
	{ key: "extraColor", label: "Color", name: "Extra color", list: EXTRA_COLORS },
];

const option = (g) => (x) =>
	`<button class="${g.draws ? "orbit-pick" : "orbit-dot"}" type="button" role="radio" data-orbit="${g.key}" data-id="${x.id}"${g.draws ? "" : ` aria-label="${x.label}" title="${x.label}" style="--c:${x.hex}"`}>${g.draws ? `<span class="orbit-pick__art"></span><span class="orbit-pick__name">${x.label}</span>` : ""}</button>`;

/** Writes the page once; paintOrbitPage fills it in. */
export function buildOrbitPage(root) {
	root.innerHTML = `<div class="orbit-show"></div>${GROUPS.map(
		// The extra's color sits right under the extras, in the same group.
		(g) => `${g.name ? "" : `<h2 class="rows-group__title" id="orbit-${g.key}-title">${g.label}</h2>`}<div class="${g.draws ? "orbit-picks" : "orbit-dots"}" role="radiogroup" ${g.name ? `aria-label="${g.name}"` : `aria-labelledby="orbit-${g.key}-title"`} data-group="${g.key}">${g.list.map(option(g)).join("")}</div>`,
	).join("")}`;
}

/** Shows `orbit` (models/orbit.js: cleanOrbit) as it is set now. */
export function paintOrbitPage(root, orbit) {
	const now = { look: orbit.look, color: orbit.color, extra: orbit.extra, extraColor: extraColorOf(orbit) };
	showOrbit(root.querySelector(".orbit-show"), orbitFace(orbit));
	for (const b of root.querySelectorAll("[data-orbit]")) {
		const { orbit: key, id } = b.dataset;
		const on = now[key] === id;
		b.setAttribute("aria-checked", String(on));
		b.tabIndex = on ? 0 : -1;
		// Each tile shows Orbit as it would be with that one picked. Still: eight rings turning at once is a lot.
		const art = b.querySelector(".orbit-pick__art");
		if (art) art.innerHTML = drawOrbit(orbitFace({ ...orbit, [key]: id })).svg;
	}
	root.querySelector('[data-group="extraColor"]').hidden = orbit.extra === "none";
}
