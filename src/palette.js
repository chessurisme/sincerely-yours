// Color palette notes. A note whose body is nothing but colors — hex or any
// format color-swatch.js understands, separated by commas, spaces or new
// lines — shows as a palette: one stripe per color. Hovering (or tapping) a
// stripe names the color from /assets/colorNames.json, nearest match when
// the exact value isn't listed, and offers to copy it.
import { findColors } from "./color-swatch.js";
import { markdownToCardHTML } from "./markdown-preview.js";

/**
 * The note as the reader sees it: markdown rendered, then read back as text.
 * The editor's markdown can carry escapes ("\#cc5500"), entities for leading
 * spaces ("&#x20;"), hard breaks, list markers, code fences or emphasis around
 * the colors — none of which are part of the palette.
 */
function noteText(md) {
	const tpl = document.createElement("template");
	tpl.innerHTML = markdownToCardHTML(md).replace(/<br\s*\/?>/gi, "\n");
	return tpl.content.textContent;
}

/** The colors of a palette note, in order, or null if the note has anything else in it. */
export function parsePaletteNote(md) {
	// Cheap check first: most notes have no color in them at all.
	if (!md || !findColors(md.replace(/\\(?=[#(),])/g, "")).length) return null;
	const text = noteText(md);
	const colors = findColors(text);
	if (!colors.length) return null;
	let rest = "";
	let at = 0;
	for (const c of colors) {
		rest += text.slice(at, c.from);
		at = c.to;
	}
	rest += text.slice(at);
	if (!/^[\s,;]*$/.test(rest)) return null;
	return colors.map((c) => ({ text: text.slice(c.from, c.to), css: c.css }));
}

// ---- Color math -------------------------------------------------------------

let probe = null;
const rgbCache = new Map();

/** Any paintable CSS color as [r, g, b] (0–255), via a 1px canvas. */
export function rgbOf(css) {
	if (rgbCache.has(css)) return rgbCache.get(css);
	if (!probe) {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 1;
		probe = canvas.getContext("2d", { willReadFrequently: true });
	}
	probe.clearRect(0, 0, 1, 1);
	probe.fillStyle = "#000";
	probe.fillStyle = css;
	probe.fillRect(0, 0, 1, 1);
	const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
	const out = [r, g, b];
	rgbCache.set(css, out);
	return out;
}

const lin = (v) => {
	v /= 255;
	return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** sRGB → CIELAB (D65), for distances that match how different colors look. */
function lab([r, g, b]) {
	const R = lin(r);
	const G = lin(g);
	const B = lin(b);
	const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
	const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
	const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
	const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Black or white, whichever reads better on the color. */
export function inkOn(css) {
	const [r, g, b] = rgbOf(css);
	const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
	return L > 0.4 ? "#111" : "#fff";
}

// ---- Names ------------------------------------------------------------------

let names = null;

function loadNames() {
	if (!names) {
		names = fetch("/assets/colorNames.json")
			.then((r) => r.json())
			.then((d) => d.colors.map((c) => ({ hex: c.hex.toUpperCase(), name: c.name, lab: lab([c.r, c.g, c.b]) })))
			.catch((e) => {
				names = null; // try again next time (offline before the file was cached)
				throw e;
			});
	}
	return names;
}

const hexOf = (rgb) => rgb.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();

/** The color's name: exact when listed, otherwise the nearest listed color. */
export async function colorName(css) {
	const list = await loadNames();
	const rgb = rgbOf(css);
	const hex = hexOf(rgb);
	const exact = list.find((c) => c.hex === hex);
	if (exact) return exact.name;
	const [l, a, b] = lab(rgb);
	let best = list[0];
	let bestD = Infinity;
	for (const c of list) {
		const d = (c.lab[0] - l) ** 2 + (c.lab[1] - a) ** 2 + (c.lab[2] - b) ** 2;
		if (d < bestD) {
			bestD = d;
			best = c;
		}
	}
	return best.name;
}

// ---- Markup -----------------------------------------------------------------

/** Plain stripes for a home card. */
export function paletteStrip(colors) {
	const strip = document.createElement("div");
	strip.className = "palette";
	for (const c of colors) {
		const s = document.createElement("span");
		s.className = "palette__swatch";
		s.style.background = c.css;
		strip.append(s);
	}
	return strip;
}
