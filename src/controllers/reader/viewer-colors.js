// The colors of the picture open in the viewer: small dots in the bar at its
// foot, which open a strip of them. A tap on a color copies it and says its
// name; the strip can be copied whole or kept as a palette card. The same
// colors tint the room behind the picture.
import { colorName, imageColors, inkOn } from "../../utils/palette.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { viewer, viewerImg } from "../../views/image-viewer.js";
import { makePaletteCard } from "./picture-colors.js";

const MOST = 6;
let colors = [];
let open = false; // closed whenever the viewer opens, so the picture has the room; kept while stepping through a card's pictures
let said = 0; // the newest words under the strip, so a slow name never writes over them

/**
 * The colors of another site's picture. It can't be read as shown, so a copy is
 * asked for that the site agrees to share; none if it won't.
 */
async function sharedColors(src) {
	if (!/^https?:/.test(src)) return [];
	const copy = new Image();
	copy.crossOrigin = "anonymous";
	copy.referrerPolicy = "no-referrer";
	copy.src = src;
	try {
		await copy.decode();
	} catch (_) {
		return [];
	}
	return imageColors(copy, MOST);
}

/** Two short lines beside the strip's buttons. */
function tell(first, second = "") {
	$("#viewer-color").replaceChildren(
		...[first, second].filter(Boolean).map((words) => {
			const line = document.createElement("span");
			line.textContent = words;
			return line;
		}),
	);
}

/** Says a color under the strip: its name (the nearest known one) and its value. */
async function say(hex, copied) {
	const turn = ++said;
	const name = await colorName(hex).catch(() => "");
	if (turn === said) tell(name || "Color", copied ? `${hex} copied` : hex);
}

function swatch(hex, i) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "viewer__swatch";
	b.style.setProperty("--c", hex);
	b.style.setProperty("--ink-on", inkOn(hex));
	b.style.setProperty("--i", String(i));
	b.dataset.color = hex;
	b.innerHTML = '<svg class="icon icon--16" aria-hidden="true"><use href="#i-copy" /></svg>';
	const label = (name) => {
		b.title = name ? `${name} · ${hex}` : hex;
		b.setAttribute("aria-label", `Copy ${name ? `${name}, ` : ""}${hex}`);
	};
	label("");
	colorName(hex).then(label).catch(() => {});
	return b;
}

function setMark(b) {
	for (const x of $("#viewer-strip").children) {
		x.classList.toggle("viewer__swatch--on", x === b);
		x.querySelector("use").setAttribute("href", x === b ? "#i-check" : "#i-copy");
	}
}

function paint() {
	const toggle = $("#viewer-colors-toggle");
	toggle.hidden = !colors.length;
	toggle.setAttribute("aria-expanded", String(open));
	$("#viewer-colors").hidden = !(open && colors.length);
}

function clear() {
	colors = [];
	said++;
	for (let i = 1; i <= 3; i++) viewer.style.removeProperty(`--tint-${i}`);
	paint();
}

async function read() {
	const { src } = viewerImg;
	let found = imageColors(viewerImg, MOST);
	if (!found.length) {
		clear(); // the last picture's colors never stand in for this one's
		found = await sharedColors(src);
		// Another picture, or none, by the time they are in.
		if (viewer.hidden || viewerImg.src !== src) return;
	}
	colors = found;
	if (!colors.length) return clear();
	for (let i = 1; i <= 3; i++) viewer.style.setProperty(`--tint-${i}`, colors[(i - 1) % colors.length]);
	$("#viewer-colors-toggle").replaceChildren(
		...colors.slice(0, 5).map((hex) => {
			const dot = document.createElement("span");
			dot.style.setProperty("--c", hex);
			return dot;
		}),
	);
	$("#viewer-strip").replaceChildren(...colors.map(swatch));
	$("#viewer-colors-save").disabled = false;
	tell("Tap a color", "to copy it");
	said++;
	paint();
}

async function copy(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch (_) {
		toast("Could not copy on this browser");
		return false;
	}
}

export function initViewerColors() {
	// Put away, it closes: the next picture opened starts whole, without the strip.
	new MutationObserver(() => {
		if (!viewer.hidden) return;
		open = false;
		clear();
	}).observe(viewer, { attributes: true, attributeFilter: ["hidden"] });
	viewerImg.addEventListener("load", read);
	viewerImg.addEventListener("error", clear);
	$("#viewer-colors-toggle").addEventListener("click", () => {
		open = !open;
		paint();
	});
	$("#viewer-strip").addEventListener("click", async (e) => {
		const b = e.target.closest(".viewer__swatch");
		if (!b) return;
		const copied = await copy(b.dataset.color);
		if (copied) setMark(b);
		say(b.dataset.color, copied);
	});
	$("#viewer-colors-copy").addEventListener("click", async () => {
		if (!(await copy(colors.join(", ")))) return;
		setMark(null);
		said++;
		tell("All copied", `${colors.length} ${colors.length === 1 ? "color" : "colors"}`);
	});
	$("#viewer-colors-save").addEventListener("click", async (e) => {
		const button = e.currentTarget;
		button.disabled = true; // once a picture: a second tap would make a second card
		await makePaletteCard(colors).catch(() => {
			button.disabled = false;
			toast("Could not save the palette card");
		});
	});
}
