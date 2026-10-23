// Fonts.
//
// A typeface shows itself: the classic pangrams, a line to try it out (size,
// weight, italic), and every letter, figure and mark in a grid.
import { loadCardFont } from "../../services/link-cards/font.js";
import { cardStrings } from "../../utils/format.js";

const PANGRAMS = ["The quick brown fox jumps over the lazy dog.", "Sphinx of black quartz, judge my vow.", "Pack my box with five dozen liquor jugs.", "How vexingly quick daft zebras jump!"];
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&@#?!%$€£¥*()[]{}<>/\\|.,:;'\"“”‘’–—-+=×÷~^_";

export function fontViewerEl(n) {
	const f = n.article.font;
	const weights = cardStrings((f.weights || []).map(String)).map(Number).filter((w) => w >= 100 && w <= 1000);
	const wrap = document.createElement("div");
	wrap.className = "specimen";
	const setFamily = (family) => wrap.style.setProperty("--specimen-font", family ? `"${family}", var(--f-sans)` : "var(--f-sans)");
	setFamily("");
	loadCardFont(f, weights.length ? weights : [400]).then(setFamily);

	const pangrams = document.createElement("section");
	pangrams.className = "specimen__pangrams";
	PANGRAMS.forEach((p, i) => pangrams.append(Object.assign(document.createElement("p"), { className: `specimen__pangram specimen__pangram--${i}`, textContent: p })));

	// Try it: type anything, at any size and weight.
	const tester = document.createElement("section");
	tester.className = "specimen__tester";
	const controls = document.createElement("div");
	controls.className = "specimen__controls";
	const size = Object.assign(document.createElement("input"), { type: "range", min: "12", max: "120", value: "48", className: "specimen__size" });
	size.setAttribute("aria-label", "Size");
	const sizeOut = Object.assign(document.createElement("span"), { className: "specimen__size-out", textContent: "48 px" });
	const weight = document.createElement("select");
	weight.className = "specimen__weight";
	weight.setAttribute("aria-label", "Weight");
	(weights.length ? weights : [400]).forEach((w) => weight.append(Object.assign(document.createElement("option"), { value: String(w), textContent: String(w), selected: w === 400 })));
	const italic = document.createElement("label");
	italic.className = "specimen__italic";
	const italicBox = Object.assign(document.createElement("input"), { type: "checkbox" });
	italicBox.disabled = !(f.styles || []).includes("italic");
	italic.append(italicBox, document.createTextNode(" Italic"));
	controls.append(size, sizeOut, weight, italic);
	const sample = document.createElement("div");
	sample.className = "specimen__sample";
	sample.contentEditable = "true";
	sample.spellcheck = false;
	sample.setAttribute("role", "textbox");
	sample.setAttribute("aria-label", "Try the font: type here");
	sample.textContent = n.article.title;
	const apply = () => {
		sample.style.fontSize = `${size.value}px`;
		sample.style.fontWeight = weight.value;
		sample.style.fontStyle = italicBox.checked ? "italic" : "normal";
		sizeOut.textContent = `${size.value} px`;
	};
	[size, weight, italicBox].forEach((c) => c.addEventListener("input", apply));
	apply();
	tester.append(controls, sample);

	const grid = document.createElement("section");
	grid.className = "specimen__grid";
	grid.setAttribute("aria-label", "Characters");
	for (const ch of GLYPHS) grid.append(Object.assign(document.createElement("span"), { className: "specimen__glyph", textContent: ch }));

	const heading = (t) => Object.assign(document.createElement("h3"), { className: "specimen__heading", textContent: t });
	wrap.append(heading("Pangrams"), pangrams, heading("Try it"), tester, heading("Characters"), grid);
	return wrap;
}
