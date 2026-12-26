// LaTeX math, drawn by KaTeX (MIT): `$x^2$` in a line, `$$…$$` as a block of
// its own. Used by cards (utils/markdown.js) and the editor
// (views/editor/math.js).
//
// KaTeX and its styles are a big download that most notes never need, so
// they come in the first time math is drawn (or when the editor loads). Till
// then the math shows as its TeX, marked `math-pending`; once KaTeX is in,
// every such spot on the page is drawn.

/** `$` math in a line, as cards and the editor read it: no space just inside the dollars, no digit just after. */
export const INLINE_MATH_RE = /^\$([^\s$](?:[^$\n]*?[^\s\\$])?)\$(?!\d)/;

/** TeX fit to sit in a line: its comments out, its lines run together. */
export const oneLine = (tex) => tex.replace(/(?<!\\)%.*$/gm, "").replace(/\s*\n\s*/g, " ").trim();

let katex = null;
let loading = null;

function escapeHTML(s) {
	return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

/** Loads KaTeX and its styles; then draws the math left waiting on the page. */
export function loadMath() {
	if (!loading) {
		loading = Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([m]) => {
			katex = m.default;
			drawPendingMath();
		});
		// A failed download (offline, first visit) may be tried again next time.
		loading.catch(() => (loading = null));
	}
	return loading;
}

/** True once KaTeX is in. */
export function mathReady() {
	return !!katex;
}

/** Draws the math that was waiting for KaTeX inside `root` (the whole page by default). */
export function drawPendingMath(root = typeof document === "undefined" ? null : document) {
	if (!katex || !root) return;
	for (const el of root.querySelectorAll(".math-pending[data-tex]")) {
		el.classList.remove("math-pending");
		el.innerHTML = texToHTML(el.dataset.tex, el.classList.contains("math-block"));
	}
}

/** The TeX as HTML: math, or the TeX itself in red if it can't be read. Before KaTeX is in, the TeX as text (and KaTeX starts loading). */
export function texToHTML(tex, display = false) {
	if (!katex) {
		loadMath().catch(() => {});
		return escapeHTML(display ? `$$${tex}$$` : `$${tex}$`);
	}
	try {
		return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "htmlAndMathml", strict: "ignore", trust: false });
	} catch (_) {
		return `<span class="math-error">${escapeHTML(tex)}</span>`;
	}
}
