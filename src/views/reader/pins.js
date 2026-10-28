// Pins in the reader (models/pins.js): numbered dots on the pictures and PDF
// pages they were put on. A tap opens the pin's comment in the comments pane,
// where it's written like any other. A picture or page that can take pins is
// a surface marked [data-pin-target] (views/reader/pictures.js,
// views/reader/pdf.js); its "Pin a comment here" button starts putting one
// down (controllers/reader/pins.js).
import { notePins } from "../../models/pins.js";
import { reader } from "./elements.js";

/** The surface in the open card a pin is on, or null. */
export function pinSurface(target) {
	return reader.querySelector(`[data-pin-target="${CSS.escape(target)}"]`);
}

/** Puts the note's pins on their pictures and pages, numbered 1, 2, 3… in the order they were made. */
export function paintPins(n) {
	const pins = notePins(n);
	for (const surface of reader.querySelectorAll("[data-pin-target]")) {
		surface.querySelector(".pins")?.remove();
		const mine = pins.map((c, i) => ({ c, num: i + 1 })).filter(({ c }) => c.pin.target === surface.dataset.pinTarget);
		if (!mine.length) continue;
		const layer = document.createElement("span");
		layer.className = "pins";
		for (const { c, num } of mine) {
			const dot = document.createElement("button");
			dot.type = "button";
			dot.className = "pin";
			dot.dataset.pin = c.id;
			dot.style.left = `${c.pin.x * 100}%`;
			dot.style.top = `${c.pin.y * 100}%`;
			// The number is drawn from an attribute, so it isn't text that highlights could catch.
			dot.dataset.num = String(num);
			dot.setAttribute("aria-label", `Pin ${num}${c.text ? `: ${c.text}` : ""}`);
			dot.title = c.text || `Pin ${num}`;
			layer.append(dot);
		}
		surface.append(layer);
	}
}

/** Scrolls to a pin and makes it pulse; false if it isn't in the card. */
export function showPin(id) {
	const dot = reader.querySelector(`.pin[data-pin="${CSS.escape(id)}"]`);
	if (!dot) return false;
	dot.scrollIntoView({ block: "center", inline: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
	dot.classList.remove("pin--flash");
	void dot.offsetWidth;
	dot.classList.add("pin--flash");
	return true;
}
