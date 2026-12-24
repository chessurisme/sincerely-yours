// The map's dialog: its heading, the rail of tools, and the card of a chosen star.
const icon = (name, size = 20) => `<svg class="icon icon--${size}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/** The dialog, before the map itself is put in it. `data`: its words (map-data.js). */
export function mapDialog(data, whole) {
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
	el.querySelector(".constellation__summary").textContent = data.summary;
	el.querySelector("[data-star-hop]").innerHTML = whole ? `${icon("orbit", 16)}Its constellation` : `${icon("galaxy", 16)}Hop here`;
	return el;
}
