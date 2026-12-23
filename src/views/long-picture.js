// Marks a long picture (models/picture-shape.js) for the styles to cut or scroll.
import { longShape } from "../models/picture-shape.js";

/**
 * Sets data-long ("tall" or "wide") on `box` when `img` is long: at once if
 * its size is known (`size`, or on the <img>), else when it has loaded.
 * `then(shape)` is told each time.
 */
export function markLong(img, box = img, size = {}, then) {
	const mark = (w, h) => {
		const shape = longShape(w, h);
		if (shape) box.dataset.long = shape;
		else delete box.dataset.long;
		then?.(shape);
	};
	if (img.complete && img.naturalWidth) mark(img.naturalWidth, img.naturalHeight);
	else mark(size.w || Number(img.getAttribute("width")), size.h || Number(img.getAttribute("height")));
	img.addEventListener("load", () => mark(img.naturalWidth, img.naturalHeight));
}

/** In the reader a wide picture scrolls sideways in `scroller`, which the keyboard can reach too. */
export function markLongToScroll(img, box, scroller, size) {
	markLong(img, box, size, (shape) => {
		if (shape === "wide") {
			scroller.tabIndex = 0;
			scroller.setAttribute("role", "group");
			scroller.setAttribute("aria-label", "Wide picture, scroll sideways");
		} else for (const a of ["tabindex", "role", "aria-label"]) scroller.removeAttribute(a);
	});
}
