// A canvas's named colors as hex, and any hex as the nearest name.
import { colorHex, COLORS, PALETTE } from "../canvas.js";

export function rgbOf(raw) {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(raw || "").trim());
	if (!m) return null;
	const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** The canvas color nearest a hex one: { color, tone }, or null when it isn't a hex color. */
export function nearestColor(raw) {
	const rgb = rgbOf(raw);
	if (!rgb) return null;
	let best = null;
	for (const color of COLORS) {
		PALETTE.light[color].forEach((hex, i) => {
			const c = rgbOf(hex);
			const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
			if (!best || d < best.d) best = { d, color, tone: i === 1 ? "light" : "bold" };
		});
	}
	return { color: best.color, tone: best.tone };
}

/** A shape's fill as a hex color, or undefined when it has none. */
export const fillHex = (el) => (el && el.type === "shape" && el.fill !== "none" ? colorHex(el.fill, el.tone === "bold" ? 2 : 1) : undefined);
