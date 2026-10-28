// Pictures in the reader: their main colors as circles in the corner, and a
// frame that keeps very tall or very wide pictures at full width (or height),
// scrolling, with a button to see the whole picture in the viewer.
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

/**
 * Each picture in `root` in a frame with a button (shown on hover) that opens
 * it whole in the viewer. A very tall picture keeps the column's width and
 * scrolls down in its frame; a very wide one keeps its height and scrolls across.
 */
export function framePictures(root) {
	root.querySelectorAll("img").forEach((img) => {
		if (img.closest("a[href], .pic-frame, .tracks, .music, .font-specimen")) return;
		const frame = document.createElement("span");
		frame.className = "pic-frame";
		img.replaceWith(frame);
		const full = document.createElement("button");
		full.type = "button";
		full.className = "pic-frame__full";
		full.setAttribute("aria-label", "Show the whole picture");
		full.title = "Show the whole picture";
		full.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-maximize" /></svg>`;
		frame.append(img, full);
		const shape = () => {
			const r = img.naturalHeight / Math.max(1, img.naturalWidth);
			frame.classList.toggle("pic-frame--tall", r > TALL);
			frame.classList.toggle("pic-frame--wide", 1 / r > WIDE);
		};
		if (img.complete && img.naturalWidth) shape();
		else img.addEventListener("load", shape, { once: true });
	});
}
