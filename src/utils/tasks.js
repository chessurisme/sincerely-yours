// Checkbox lines written the way other apps copy them, turned into the one
// form notes are saved in (`- [ ] text` / `- [x] text`):
//   `-[ ] a`  `- [] a`  `-[]a`  `* [X] a`  `• [x] a`  `[ ] a`  `[x] a`
//   `☐ a`  `☑ a`  `☒ a`  `✅ a`  `✓ a`  `✔ a`  `□ a`
// `[x](url)` at the start of a line is a link, not a checkbox, so it stays.

import { aroundPictures } from "./held-pictures.js";

const BRACKET_RE = /^([ \t]*)(?:[-*+•◦▪‣][ \t]*)?\[([ xX✓✔]?)\](?![(:[])[ \t]*(.*)$/;
const SYMBOL_RE = /^([ \t]*)(?:[-*+•][ \t]*)?([☐□❏❑☑☒✅✓✔])[ \t]+(\S.*)$/;
const DONE_SYMBOLS = /[☑☒✅✓✔]/;

/** The markdown with every checkbox line in the `- [ ] text` form. */
export function normalizeTasks(md) {
	return aroundPictures(md, normalizeLines);
}

function normalizeLines(md) {
	if (!md || !/[[☐□❏❑☑☒✅✓✔]/.test(md)) return md || "";
	let fence = false;
	return md
		.split("\n")
		.map((line) => {
			if (/^[ \t]*(```|~~~)/.test(line)) fence = !fence;
			if (fence) return line;
			let m = BRACKET_RE.exec(line);
			if (m) {
				const [, indent, mark, text] = m;
				// Already the saved form: leave the line exactly as it is.
				if (/^[ \t]*[-*+][ \t]+\[[ xX]\]([ \t]|$)/.test(line)) return line;
				return `${indent}- [${mark.trim() ? "x" : " "}]${text ? ` ${text}` : ""}`;
			}
			m = SYMBOL_RE.exec(line);
			if (m) {
				const [, indent, mark, text] = m;
				return `${indent}- [${DONE_SYMBOLS.test(mark) ? "x" : " "}] ${text}`;
			}
			return line;
		})
		.join("\n");
}

/** True when the text has at least one checkbox line in any of the forms above. */
export function hasTaskLines(text) {
	return normalizeTasks(text) !== text || /^[ \t]*[-*+][ \t]+\[[ xX]\]/m.test(text || "");
}
