// Shows a small color swatch in front of any color value written in a note:
// hex (`#c50`, `#cc5500`, `#cc550080`), CSS color functions (`rgb()`,
// `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`), and
// the non-CSS `hsv()`/`hsb()` and `cmyk()` notations, which are converted to
// `rgb()` first. Every candidate is checked with `CSS.supports`, so anything
// the browser can't paint (e.g. `#beefy`, `rgb(nope)`) gets no swatch.
//
// Used in two places: as a ProseMirror decoration plugin in the body editor
// (the swatch is a widget, so it never ends up in the saved markdown), and
// as a post-pass over the rendered card HTML.
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

// Hex needs 3, 4, 6 or 8 digits and must not touch other word characters, so
// "#1", "#12345" and "abc#fff" don't match.
const COLOR_RE =
	/(?<![\w&#-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hsva?|hsba?|hwb|lab|lch|oklab|oklch|color|cmyk)\([^()\n]{1,80}\)/gi;

const NUM_RE = /-?\d*\.?\d+(?:e-?\d+)?%?/gi;

// Channels written with a "%" or above 1 are read as 0–100; plain 0–1 values
// are read as fractions, so both `hsv(20, 100%, 80%)` and `hsv(20, 1, .8)` work.
function toFractions(parts) {
	const percent = parts.some((p) => p.endsWith("%") || parseFloat(p) > 1);
	return parts.map((p) => {
		const n = parseFloat(p);
		return Math.min(1, Math.max(0, percent ? n / 100 : n));
	});
}

function alphaOf(part) {
	if (part == null) return 1;
	const n = parseFloat(part);
	return Math.min(1, Math.max(0, part.endsWith("%") ? n / 100 : n));
}

function rgbString(r, g, b, a) {
	const c = (v) => Math.round(v * 255);
	return `rgb(${c(r)} ${c(g)} ${c(b)} / ${a})`;
}

function hsvToCss(nums) {
	if (nums.length < 3) return null;
	const h = (((parseFloat(nums[0]) % 360) + 360) % 360) / 60;
	const [s, v] = toFractions(nums.slice(1, 3));
	const f = (n) => {
		const k = (n + h) % 6;
		return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
	};
	return rgbString(f(5), f(3), f(1), alphaOf(nums[3]));
}

function cmykToCss(nums) {
	if (nums.length < 4) return null;
	const [c, m, y, k] = toFractions(nums.slice(0, 4));
	return rgbString((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k), alphaOf(nums[4]));
}

// Turns a matched color string into something CSS can paint, or null.
function toCssColor(text) {
	const fn = /^([a-z]+)\(/i.exec(text)?.[1].toLowerCase();
	let css = text;
	if (fn && /^(hsva?|hsba?|cmyk)$/.test(fn)) {
		const nums = text.slice(fn.length).match(NUM_RE) || [];
		css = fn === "cmyk" ? cmykToCss(nums) : hsvToCss(nums);
	}
	if (!css) return null;
	if (typeof CSS === "undefined" || !CSS.supports) return css;
	return CSS.supports("color", css) ? css : null;
}

export function findColors(text) {
	const found = [];
	for (const m of text.matchAll(COLOR_RE)) {
		const css = toCssColor(m[0]);
		if (css) found.push({ from: m.index, to: m.index + m[0].length, css });
	}
	return found;
}

export function createSwatch(css) {
	const el = document.createElement("span");
	el.className = "color-swatch";
	el.style.setProperty("--swatch", css);
	el.setAttribute("aria-hidden", "true");
	el.contentEditable = "false";
	return el;
}

// ── Editor ────────────────────────────────────────────────────────────────

function buildDecorations(doc) {
	const decos = [];
	doc.descendants((node, pos) => {
		if (!node.isText) return;
		for (const { from, css } of findColors(node.text)) {
			// `marks` draws the swatch inside the same inline wrappers as the
			// text, so it sits inside an inline-code pill rather than before it.
			decos.push(
				Decoration.widget(pos + from, () => createSwatch(css), {
					side: -1,
					marks: node.marks,
					ignoreSelection: true,
					key: `color-swatch:${css}`,
				}),
			);
		}
	});
	return DecorationSet.create(doc, decos);
}

const colorSwatchKey = new PluginKey("colorSwatch");

const colorSwatchPlugin = $prose(
	() =>
		new Plugin({
			key: colorSwatchKey,
			state: {
				init: (_, state) => buildDecorations(state.doc),
				apply: (tr, set) => (tr.docChanged ? buildDecorations(tr.doc) : set),
			},
			props: {
				decorations: (state) => colorSwatchKey.getState(state),
			},
		}),
);

export function colorSwatchFeature(editor) {
	editor.use(colorSwatchPlugin);
}

// ── Cards ─────────────────────────────────────────────────────────────────

// Inserts swatches into already-sanitized HTML. The swatch elements are built
// here (not passed through DOMPurify), and their only dynamic input is a
// color string that `CSS.supports` already accepted.
export function addColorSwatches(html) {
	if (!html || typeof document === "undefined") return html;
	const tpl = document.createElement("template");
	tpl.innerHTML = html;
	const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
	const textNodes = [];
	while (walker.nextNode()) textNodes.push(walker.currentNode);
	for (const node of textNodes) {
		const colors = findColors(node.data);
		// Walk backwards so earlier offsets stay valid after each split.
		for (let i = colors.length - 1; i >= 0; i--) {
			const rest = node.splitText(colors[i].from);
			rest.before(createSwatch(colors[i].css));
		}
	}
	return tpl.innerHTML;
}
