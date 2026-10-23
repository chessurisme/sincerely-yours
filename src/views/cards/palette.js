// A palette note's card: plain stripes.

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
