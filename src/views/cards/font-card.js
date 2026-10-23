// A typeface's card.
import { loadCardFont } from "../../services/link-cards/font.js";

/** A typeface's card: "Aa" and its name, set in the font itself. */
export function fontCardEl(n) {
	const f = n.article.font || {};
	const wrap = document.createElement("div");
	wrap.className = "fontcard";
	const aa = Object.assign(document.createElement("span"), { className: "fontcard__aa", textContent: "Aa" });
	const name = Object.assign(document.createElement("span"), { className: "fontcard__name", textContent: n.title || n.article.title });
	const meta = Object.assign(document.createElement("span"), { className: "fontcard__meta", textContent: n.article.description || "" });
	wrap.append(aa, name, meta);
	loadCardFont(f, [400]).then((family) => {
		if (family) [aa, name].forEach((el) => (el.style.fontFamily = `"${family}", var(--f-sans)`));
	});
	return wrap;
}
