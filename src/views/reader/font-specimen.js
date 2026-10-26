// Fonts.
//
// A typeface shows itself: the classic pangrams (one line each, slid sideways
// like code), a paragraph to read it in (a new one on Shuffle), a line to try
// it out (size, weight, italic), every weight it has in a few words of its
// own, and every letter, figure and mark in a grid.
import { loadCardFont } from "../../services/link-cards/font.js";
import { cardStrings } from "../../utils/format.js";

const PANGRAMS = ["The quick brown fox jumps over the lazy dog.", "Sphinx of black quartz, judge my vow.", "Pack my box with five dozen liquor jugs.", "How vexingly quick daft zebras jump!"];
// Paragraphs to read a typeface in, in the app's own voice. Shuffle picks another.
const PARAGRAPHS = [
	"Dear you, I found this tucked between the pages of an old book: a pressed violet, a bus ticket, and a list of things I wanted to remember. Most of them I still do. The rest, I think, remembered me.",
	"The kettle clicked off just as the rain started. I wrote three lines, crossed out two, and kept the one that sounded most like the truth. Some days a single honest sentence is the whole letter.",
	"Keep the little things: the receipt from the café where you laughed too loud, the leaf that landed on your notebook, the song that was playing when everything made sense for a minute or two.",
	"I meant to write sooner. The days filled up with errands and small kindnesses and one very stubborn jar of jam. But I thought of you each morning, somewhere between the first sip and the second.",
	"Tonight the street is quiet enough to hear the moths. I am writing by the lamp, slowly, the way you taught me: one thought at a time, no hurry, every word allowed to take up exactly the room it needs.",
	"Here is what I know so far. Bread is better torn than sliced. Letters are better kept than sent, unless they are to you. And the best ideas arrive on walks, never at desks, always without a pen.",
	"Somewhere in a drawer there is a postcard I never mailed. It says only: wish you were here, and the weather is lovely, and I have started to keep a journal again. All three are still true.",
	"An envelope, a stamp, a name in careful handwriting. Such a small ritual for so much feeling. I am glad we still have places to put the things we cannot quite say out loud just yet.",
];

// Each weight, with a few words that fit how heavy it sits on the page.
const WEIGHT_WORDS = {
	100: ["Hairline", "a whisper in pencil"],
	200: ["Extra light", "morning fog on the window"],
	300: ["Light", "a letter read by candlelight"],
	400: ["Regular", "sincerely, every single day"],
	500: ["Medium", "tea, steeped just right"],
	600: ["Semibold", "a note underlined twice"],
	700: ["Bold", "signed, sealed, delivered"],
	800: ["Extra bold", "ink pressed right through the page"],
	900: ["Black", "the wax seal on the envelope"],
	1000: ["Ultra", "said with my whole chest"],
};
const nearestWords = (w) => WEIGHT_WORDS[Math.min(1000, Math.max(100, Math.round(w / 100) * 100))];

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&@#?!%$€£¥*()[]{}<>/\\|.,:;'\"“”‘’–—-+=×÷~^_";

export function fontViewerEl(n) {
	const f = n.article.font;
	const weights = cardStrings((f.weights || []).map(String)).map(Number).filter((w) => w >= 100 && w <= 1000);
	const wrap = document.createElement("div");
	wrap.className = "specimen";
	const setFamily = (family) => wrap.style.setProperty("--specimen-font", family ? `"${family}", var(--f-sans)` : "var(--f-sans)");
	setFamily("");
	loadCardFont(f, weights.length ? weights : [400]).then(setFamily);

	// One line each, never wrapped: slide sideways to read the rest.
	const pangrams = document.createElement("section");
	pangrams.className = "specimen__pangrams";
	PANGRAMS.forEach((p, i) => {
		const line = Object.assign(document.createElement("p"), { className: `specimen__pangram specimen__pangram--${i}`, textContent: p, tabIndex: 0 });
		line.setAttribute("aria-label", `Pangram: ${p}`);
		pangrams.append(line);
	});

	// A paragraph to read it in; Shuffle brings another.
	const reading = document.createElement("section");
	reading.className = "specimen__reading";
	const para = document.createElement("p");
	para.className = "specimen__paragraph";
	let paraAt = Math.floor(Math.random() * PARAGRAPHS.length);
	para.textContent = PARAGRAPHS[paraAt];
	const shuffle = Object.assign(document.createElement("button"), { type: "button", className: "specimen__chip", textContent: "Shuffle" });
	shuffle.setAttribute("aria-label", "Show another paragraph");
	shuffle.addEventListener("click", () => {
		paraAt = (paraAt + 1 + Math.floor(Math.random() * (PARAGRAPHS.length - 1))) % PARAGRAPHS.length;
		para.classList.remove("is-new");
		void para.offsetWidth;
		para.textContent = PARAGRAPHS[paraAt];
		para.classList.add("is-new");
	});
	reading.append(para);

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

	// Every weight, each in its own few words; tucked away until asked for.
	const allWeights = (weights.length ? weights : [400]).slice().sort((a, b) => a - b);
	const weightsBox = document.createElement("section");
	weightsBox.className = "specimen__weights";
	weightsBox.hidden = true;
	for (const w of allWeights) {
		const [label, words] = nearestWords(w);
		const row = document.createElement("div");
		row.className = "specimen__weight-row";
		const tag = Object.assign(document.createElement("span"), { className: "specimen__weight-tag", textContent: `${w} · ${label}` });
		const line = Object.assign(document.createElement("p"), { className: "specimen__weight-line", textContent: words, tabIndex: 0 });
		line.style.fontWeight = String(w);
		row.append(tag, line);
		weightsBox.append(row);
	}
	const showWeights = Object.assign(document.createElement("button"), { type: "button", className: "specimen__chip", textContent: `Show all ${allWeights.length} weight${allWeights.length === 1 ? "" : "s"}` });
	showWeights.setAttribute("aria-expanded", "false");
	showWeights.addEventListener("click", () => {
		const open = weightsBox.hidden;
		weightsBox.hidden = !open;
		showWeights.setAttribute("aria-expanded", String(open));
		showWeights.textContent = open ? "Hide weights" : `Show all ${allWeights.length} weight${allWeights.length === 1 ? "" : "s"}`;
	});

	const heading = (t, ...extra) => {
		const h = Object.assign(document.createElement("h3"), { className: "specimen__heading" });
		h.append(Object.assign(document.createElement("span"), { textContent: t }), ...extra);
		return h;
	};
	wrap.append(heading("Pangrams"), pangrams, heading("Read it", shuffle), reading, heading("Weights", showWeights), weightsBox, heading("Try it"), tester, heading("Characters"), grid);
	return wrap;
}
