// Color palette notes. A note whose body is nothing but colors — hex or any
// format utils/colors.js understands, separated by commas, spaces or new
// lines — shows as a palette: one stripe per color. Hovering (or tapping) a
// stripe names the color from /assets/colorNames.json, nearest match when
// the exact value isn't listed, and offers to copy it.
import { findColors } from "./colors.js";
import { markdownToCardHTML } from "./markdown.js";

/**
 * The note as the reader sees it: markdown rendered, then read back as text.
 * The editor's markdown can carry escapes ("\#cc5500"), entities for leading
 * spaces ("&#x20;"), hard breaks, list markers, code fences or emphasis around
 * the colors — none of which are part of the palette.
 */
function noteText(md) {
	// The SY API asks what kind a card is on the server, where there is no page to render into.
	if (typeof document === "undefined") return plainText(md);
	const tpl = document.createElement("template");
	tpl.innerHTML = markdownToCardHTML(md).replace(/<br\s*\/?>/gi, "\n");
	return tpl.content.textContent;
}

/**
 * The same reading without a page: the markup the editor saves around colors
 * taken off by hand. Close enough to tell a note of only colors from one with
 * words in it, which is all a palette needs.
 */
function plainText(md) {
	return md
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]*>/g, " ")
		.replace(/&#x20;|&nbsp;/gi, " ")
		.replace(/^[ \t]*(?:```|~~~).*$/gm, "")
		.replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1")
		.replace(/[*_`]/g, "");
}

/** The colors of a palette note, in order, or null if the note has anything else in it. */
export function parsePaletteNote(md) {
	// Cheap checks first: a pasted picture is something else (and megabytes to look through),
	// and most notes have no color in them at all.
	if (!md || md.includes("](data:image/") || !findColors(md.replace(/\\(?=[#(),])/g, "")).length) return null;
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
function rgbOf(css) {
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

// ---- Colors in a picture ----------------------------------------------------

/**
 * Another site's picture can't be read as shown, so a copy is asked for that
 * the site agrees to share; null if it won't, or if `src` is no web address.
 */
export async function sharedCopy(src) {
	if (!/^https?:/.test(src)) return null;
	const copy = new Image();
	copy.crossOrigin = "anonymous";
	copy.referrerPolicy = "no-referrer";
	copy.src = src;
	try {
		await copy.decode();
		return copy;
	} catch (_) {
		return null;
	}
}

/**
 * The main colors in a loaded <img>, most of the picture first, as "#RRGGBB":
 * k-means over a small copy of it, with colors that look alike merged. Empty
 * when the picture can't be read (another site's picture, not loaded yet).
 */
export function imageColors(img, count = 5) {
	if (!img.naturalWidth) return [];
	const size = 56;
	const canvas = document.createElement("canvas");
	const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
	canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
	canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	let data;
	try {
		ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
		data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
	} catch (_) {
		return [];
	}
	const px = [];
	for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) px.push([data[i], data[i + 1], data[i + 2]]);
	if (!px.length) return [];
	const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
	// Start from colors far apart, so small bright accents get a center too.
	const k = Math.min(10, px.length);
	const centers = [px[Math.floor(px.length / 2)].slice()];
	while (centers.length < k) {
		let far = px[0];
		let farD = -1;
		for (const p of px) {
			const d = Math.min(...centers.map((c) => dist(p, c)));
			if (d > farD) {
				farD = d;
				far = p;
			}
		}
		centers.push(far.slice());
	}
	let sizes = [];
	for (let round = 0; round < 8; round++) {
		const sums = centers.map(() => [0, 0, 0, 0]);
		for (const p of px) {
			let best = 0;
			let bestD = Infinity;
			centers.forEach((c, i) => {
				const d = dist(p, c);
				if (d < bestD) {
					bestD = d;
					best = i;
				}
			});
			const s = sums[best];
			s[0] += p[0];
			s[1] += p[1];
			s[2] += p[2];
			s[3]++;
		}
		sums.forEach((s, i) => s[3] && (centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]));
		sizes = sums.map((s) => s[3]);
	}
	const clusters = centers
		.map((c, i) => ({ rgb: c.map(Math.round), size: sizes[i] }))
		.filter((c) => c.size)
		.sort((a, b) => b.size - a.size);
	const kept = [];
	for (const c of clusters) {
		const l = lab(c.rgb);
		if (kept.some((k2) => Math.hypot(...k2.lab.map((v, i) => v - l[i])) < 14)) continue;
		kept.push({ ...c, lab: l });
		if (kept.length === count) break;
	}
	return kept.map((c) => `#${hexOf(c.rgb)}`);
}
