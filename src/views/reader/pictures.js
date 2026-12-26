// Pictures in the reader: their main colors as circles in the corner, and a
// frame that shows every picture whole (a long one to scroll); and the pin
// button a PDF page has.
import { noted } from "../../models/problems.js";
import { pictureKey } from "../../models/pins.js";
import { colorName, imageColors } from "../../utils/palette.js";
import { markLongToScroll } from "../long-picture.js";

// A picture card's main colors, as overlapping circles in the picture's
// corner. Pointing at the picture fans them out; a tap copies one, and a
// right-click (or long press) offers a palette card, a copy or a share
// (controllers/reader/picture-colors.js).
export function addPictureColors(img) {
	const wrap = document.createElement("span");
	wrap.className = "pic";
	img.replaceWith(wrap);
	wrap.append(img);
	const fill = () => {
		const colors = imageColors(img, 5);
		if (colors.length < 2) return;
		const row = document.createElement("div");
		row.className = "pic-colors";
		row.setAttribute("role", "group");
		row.setAttribute("aria-label", "Colors in this picture");
		row.dataset.colors = colors.join(",");
		colors.forEach((c, i) => {
			const dot = document.createElement("button");
			dot.type = "button";
			dot.className = "pic-colors__dot";
			dot.style.setProperty("--c", c);
			dot.style.setProperty("--i", String(i));
			dot.dataset.color = c;
			dot.title = `Copy ${c}`;
			dot.setAttribute("aria-label", `Copy ${c}`);
			colorName(c)
				.then((name) => {
					dot.title = `${name} · ${c}`;
					dot.setAttribute("aria-label", `Copy ${name}, ${c}`);
				})
				.catch(noted("The name of a picture's color did not load", { part: "Reader" }));
			row.append(dot);
		});
		wrap.append(row);
	};
	if (img.complete && img.naturalWidth) fill();
	else img.addEventListener("load", fill, { once: true });
}

function toolButton(cls, label, icon) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = cls;
	b.setAttribute("aria-label", label);
	b.title = label;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${icon}" /></svg>`;
	return b;
}

/** The button that starts putting a pin on a picture or a PDF page. */
export function pinButton() {
	return toolButton("pin-add", "Pin a comment here", "message-square-plus");
}

/**
 * Each picture in `root` in a frame, shown whole: never wider than the column
 * or than its own size. Only a picture card's wide one scrolls in its frame. Pins sit on the picture
 * itself, so they move with it
 * (views/reader/pins.js); they're put down from the viewer a tap on the
 * picture opens, where its tools are.
 */
export function framePictures(root) {
	root.querySelectorAll("img").forEach((img) => {
		if (img.closest("a[href], .pic-frame, .tracks, .music, .font-specimen")) return;
		const frame = document.createElement("span");
		frame.className = "pic-frame";
		// Its layout (full width, or left or right with words beside it) is the
		// frame's, unless a captioned figure around it carries it (utils/markdown.js).
		if (!img.closest("figure[data-layout], figure[data-width]")) {
			if (img.dataset.layout) frame.dataset.layout = img.dataset.layout;
			if (img.dataset.width) {
				frame.dataset.width = img.dataset.width;
				frame.style.setProperty("--pic-w", `${img.dataset.width}%`);
			}
		}
		img.replaceWith(frame);
		const scroll = document.createElement("span");
		scroll.className = "pic-frame__scroll";
		const surface = document.createElement("span");
		surface.className = "pic-surface";
		surface.dataset.pinTarget = img.dataset.pinKey || pictureKey(img.getAttribute("src") || "");
		surface.append(img);
		scroll.append(surface);
		frame.append(scroll);
		// A picture card's own picture: a long one is shown large, to scroll through.
		const pic = frame.closest(".pic");
		if (pic) markLongToScroll(img, pic, scroll);
	});
}
