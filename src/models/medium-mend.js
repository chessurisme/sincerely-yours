// Medium stories come through Freedium, which moved its pictures in 2026 (from
// "/img/700/<id>" to "/img/medium/700/<id>"). Cards saved after that kept addresses
// that lead nowhere, and captions with their HTML written out. No DOM, tested.

/** Freedium's copy of a picture, on Medium's own image server. */
export function mediumPicture(src) {
	const m = /\/img\/(?:medium\/)?\d+\/([^/]+)$/.exec(src || "");
	return m ? `https://miro.medium.com/v2/resize:fit:1400/${m[1]}` : src || "";
}

/**
 * A story's address by its ID alone. Freedium doesn't know a publication's own
 * address (uxdesign.cc/…), but finds the same story by this one.
 */
export const mediumById = (id) => `https://medium.com/p/${id}`;

const BROKEN = /https:\/\/[a-z0-9.-]+\/img\/medium\/\d+\/[^\s)"]+/g;
// A picture's caption in Markdown: ![alt](address "caption").
const CAPTION = /(!\[[^\]]*\]\([^\s)]+ ")((?:[^"\\]|\\.)*)("\))/g;

const wordsOf = (caption) =>
	caption
		.replace(/<[^>]*>/g, "")
		.replace(/\s+/g, " ")
		.trim();

/** A story's title without the " | by Author | Medium" its page adds. */
export const mediumTitle = (title) => (title || "").replace(/\s+\|\s+(?:by\s+[^|]+\|\s+)?(?:[^|]+\|\s+)?Medium$/i, "").trim();

/** A card's text with its Medium pictures and captions put right; the same text when nothing is broken. */
export function mendMedium(body) {
	if (typeof body !== "string" || !body.includes("/img/medium/")) return body;
	return body.replace(BROKEN, mediumPicture).replace(CAPTION, (all, open, caption, close) => (caption.includes("<") ? open + wordsOf(caption) + close : all));
}
