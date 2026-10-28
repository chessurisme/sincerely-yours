// Pictures in the reader: their main colors as circles in the corner, and a
// frame that keeps very tall or very wide pictures at full width (or height),
// scrolling, with buttons to pin a comment on them or see them whole.
import { pictureKey } from "../../models/pins.js";
import { colorName, imageColors } from "../../utils/palette.js";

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
				.catch(() => {});
			row.append(dot);
		});
		wrap.append(row);
	};
	if (img.complete && img.naturalWidth) fill();
	else img.addEventListener("load", fill, { once: true });
}

// How far past the screen's shape a picture has to be to scroll in its frame.
const TALL = 2.2; // height over width
const WIDE = 3; // width over height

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
 * Each picture in `root` in a frame, with buttons (shown on hover) to pin a
 * comment on it and to see it whole in the viewer. A very tall picture keeps
 * the column's width and scrolls down in its frame; a very wide one keeps its
 * height and scrolls across. Pins sit on the picture itself, so they scroll
 * with it (views/reader/pins.js).
 */
export function framePictures(root) {
	root.querySelectorAll("img").forEach((img) => {
		if (img.closest("a[href], .pic-frame, .tracks, .music, .font-specimen")) return;
		const frame = document.createElement("span");
		frame.className = "pic-frame";
		img.replaceWith(frame);
		const tools = document.createElement("span");
		tools.className = "pic-frame__tools";
		tools.append(pinButton(), toolButton("pic-frame__full", "Show the whole picture", "maximize"));
		const scroll = document.createElement("span");
		scroll.className = "pic-frame__scroll";
		const surface = document.createElement("span");
		surface.className = "pic-surface";
		surface.dataset.pinTarget = img.dataset.pinKey || pictureKey(img.getAttribute("src") || "");
		surface.append(img);
		scroll.append(surface);
		frame.append(tools, scroll);
		const shape = () => {
			const r = img.naturalHeight / Math.max(1, img.naturalWidth);
			frame.classList.toggle("pic-frame--tall", r > TALL);
			frame.classList.toggle("pic-frame--wide", 1 / r > WIDE);
		};
		if (img.complete && img.naturalWidth) shape();
		else img.addEventListener("load", shape, { once: true });
	});
}
