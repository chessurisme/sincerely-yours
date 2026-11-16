// A canvas card's face on Cards: its first page, drawn small.
import { state } from "../../models/state.js";
import { picture } from "./render.js";
import { fillReal, realHolder } from "./real.js";

export function canvasCardEl(n) {
	const box = document.createElement("div");
	box.className = "cv-face";
	const page = n.canvas.pages[0];
	const notes = new Map(state.notes.map((x) => [x.id, x]));
	const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
	const ctx = { notes, boxes: new Map(state.boxes.map((b) => [b.id, b])) };
	const pic = page && page.elements.length ? picture(page.elements, { theme, byId: new Map(page.elements.map((e) => [e.id, e])), ...ctx, pad: 16, background: false, real: { realHolder } }) : null;
	if (pic) {
		box.innerHTML = pic.svg;
		fillReal(box, ctx);
		const svg = box.firstElementChild;
		svg.removeAttribute("width");
		svg.removeAttribute("height");
		svg.setAttribute("aria-hidden", "true");
		svg.style.aspectRatio = `${Math.max(pic.w, 1)} / ${Math.max(pic.h, 1)}`;
	} else {
		box.classList.add("cv-face--empty");
		box.textContent = "An empty canvas";
	}
	const count = n.canvas.pages.length;
	if (count > 1) {
		const pages = document.createElement("span");
		pages.className = "cv-face__pages";
		pages.textContent = `${count} pages`;
		box.append(pages);
	}
	return box;
}
