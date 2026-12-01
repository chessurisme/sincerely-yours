// The face of a shared card: the only things a 24-hour link ever holds.
// The app builds it (src/models/share.js), and this checks it again, since
// anyone can post anything to the API. Comments, tags and boxes have no place
// here, so there is no field for them. A note the person wrote carries its own
// words (`text`); a link card never does, and the app sends none for it.

export const SHARE_LIMIT = 10;
export const SHARE_HOURS = 24;
export const SHARE_SECONDS = SHARE_HOURS * 3600;

// About 190 KB of picture once it is decoded.
export const IMAGE_MAX_CHARS = 260_000;

// A note's words, at most. A link is one Redis value, and a request to the
// free plan can hold about 1 MB: this, the picture and the rest fit with room.
export const TEXT_MAX_CHARS = 100_000;

const IMAGE_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;

export const validId = (id) => typeof id === "string" && ID_RE.test(id);

/** A note's words: line breaks kept (they are the formatting), nothing else of the page. */
const words = (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim().slice(0, TEXT_MAX_CHARS) : "");

const str = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A web address that is safe to put in a link: http or https, nothing else. */
function webUrl(v) {
	if (typeof v !== "string" || v.length > 2000) return "";
	try {
		const u = new URL(v);
		return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
	} catch (_) {
		return "";
	}
}

const httpsUrl = (v) => {
	const u = webUrl(v);
	return u.startsWith("https:") ? u : "";
};

/** The face, cleaned; or null when there is nothing to show. */
export function cleanFace(raw) {
	if (!raw || typeof raw !== "object") return null;
	const image = typeof raw.image === "string" && raw.image.length <= IMAGE_MAX_CHARS && IMAGE_RE.test(raw.image) ? raw.image : "";
	const face = {
		kind: str(raw.kind, 30).toLowerCase(),
		label: str(raw.label, 30),
		title: str(raw.title, 300),
		url: webUrl(raw.url),
		source: str(raw.source, 80),
		hook: str(raw.hook, 300),
		text: words(raw.text),
		from: str(raw.from, 60),
		image,
		// A site's own cover the browser couldn't shrink (the site won't let
		// other pages read it): the page shows it from the site, https only.
		imageUrl: image ? "" : httpsUrl(raw.imageUrl),
	};
	return face.title || face.url || face.image || face.imageUrl || face.text ? face : null;
}

/** Whether the card opens on its author's site instead of being read here. */
export const isArticleKind = (kind) => kind === "article" || kind === "wikipedia";
