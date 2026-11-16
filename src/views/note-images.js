// Read rendered image sources for the download controller.
import { markdownToCardHTML } from "../utils/markdown.js";
/** The pictures in a note's text (pasted or linked), as image sources. */
export function noteImageSources(n) {
	// Most notes have no picture: no need to draw the whole note to find out.
	if (!n.body || (!n.body.includes("![") && !/<img/i.test(n.body))) return [];
	const box = document.createElement("div");
	box.innerHTML = markdownToCardHTML(n.body);
	return Array.from(box.querySelectorAll("img[src]")).map((img) => img.getAttribute("src")).filter((src) => /^(data:image\/|https?:|blob:)/.test(src));
}
