// The width a fetched article's site shows a picture at, when that's smaller
// than the file (a 240px badge shown at 120px). Markdown has no place for a
// size, so it rides on the picture's address as `#width=120`: it survives the
// editor, and the site never sees it.
const WIDTH_RE = /#width=(\d+)$/;

/** `src` that remembers its width. An address with its own `#` stays as it is. */
export function withWidth(src, width) {
	return src.includes("#") ? src : `${src}#width=${width}`;
}

/** The width `src` remembers, or 0. */
export function pictureWidth(src) {
	return Number(WIDTH_RE.exec(src)?.[1]) || 0;
}

/** `src` without its width: the picture's own address. */
export function bareSrc(src) {
	return src.replace(WIDTH_RE, "");
}
