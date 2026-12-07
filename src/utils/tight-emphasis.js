// Emphasis with a space inside its marks: `*“How do I monetise this?” *` or
// `** bold**`. Markdown leaves those as plain stars, so the words showed with
// stars around them. Here the space goes and the marks hold the words. Only
// when one side is tight and the other has the space: `5 * 3 * 2` has spaces on
// both and stays as it is, as does a list's `* item`. Code is left alone.

// Marks, then words starting tight with a space before the closing marks; or
// marks with a space after, then words ending tight. The same marks close.
const LOOSE_END = /(^|[\s([{"'“‘])(\*{1,3}|_{1,3})([^\s*_][^*_\n]*?)[ \t]+\2(?=$|[\s.,;:!?)\]}"'”’])/g;
const LOOSE_START = /(^|[\s([{"'“‘])(\*{1,3}|_{1,3})[ \t]+([^*_\n]*?[^\s*_])\2(?=$|[\s.,;:!?)\]}"'”’])/g;

function tightenLine(line) {
	// Code spans stay as written: split on backticks and change only the parts outside.
	return line
		.split(/(`+[^`]*`+)/)
		.map((part, i) => {
			if (i % 2) return part;
			let out = part.replace(LOOSE_END, (m, lead, mark, words) => `${lead}${mark}${words}${mark}`);
			// "* item*" at a line's start is a list, not emphasis.
			out = out.replace(LOOSE_START, (m, lead, mark, words, at, whole) => (i === 0 && mark === "*" && !whole.slice(0, at + lead.length).trim() ? m : `${lead}${mark}${words}${mark}`));
			return out;
		})
		.join("");
}

/** The Markdown with loose emphasis made tight (fenced code blocks left alone). */
export function tightenEmphasis(md) {
	if (!md || !/[*_]/.test(md)) return md;
	let fence = "";
	return md
		.split("\n")
		.map((line) => {
			const f = /^\s*(`{3,}|~{3,})/.exec(line);
			if (f) {
				if (!fence) fence = f[1][0];
				else if (f[1][0] === fence) fence = "";
				return line;
			}
			return fence || /^( {4}|\t)/.test(line) ? line : tightenLine(line);
		})
		.join("\n");
}
