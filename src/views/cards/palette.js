// A palette note's card: plain stripes.

/** Plain stripes for a home card. */
export function paletteStrip(colors) {
	const strip = document.createElement("div");
	strip.className = "color-strip";
	for (const c of colors) {
		const s = document.createElement("span");
		s.className = "color-strip__swatch";
		s.style.background = c.css;
		strip.append(s);
	}
	return strip;
}
