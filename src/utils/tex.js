// LaTeX math, drawn by KaTeX (MIT): `$x^2$` in a line, `$$…$$` as a block of
// its own. Used by cards (utils/markdown.js) and the editor
// (views/editor/math.js); KaTeX's styles and fonts come in with main.js.
import katex from "katex";

/** `$` math in a line, as cards and the editor read it: no space just inside the dollars, no digit just after. */
export const INLINE_MATH_RE = /^\$([^\s$](?:[^$\n]*?[^\s\\$])?)\$(?!\d)/;

/** The TeX as HTML: math, or the TeX itself in red if it can't be read. */
export function texToHTML(tex, display = false) {
	try {
		return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "htmlAndMathml", strict: "ignore", trust: false });
	} catch (_) {
		const esc = tex.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
		return `<span class="math-error">${esc}</span>`;
	}
}
