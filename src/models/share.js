// 24-hour share links: what a link shows, and the rules around it. No DOM and
// no network here (services/share.js talks to api/share.js).
//
// A link shows a card's face and nothing more: its kind, title, link, the
// site's name, the line under an article's title, and one picture. A note's
// own writing, comments, tags and boxes are never part of it.
import { TYPE_LABEL } from "./card-types.js";
import { cardType } from "./note.js";

export const SHARE_LIMIT = 10; // live links per Google account (api/_share-face.js says the same)
export const SHARE_HOURS = 24;
export const SHARE_PICTURE_PX = 1000; // the picture is shrunk to this on its longest side
export const SHARE_PICTURE_CHARS = 200_000; // and kept under this many characters of base64

const MD_PICTURE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/;

const isWeb = (u) => typeof u === "string" && /^https?:\/\//i.test(u);

/** A short mark of some text, to tell whether it changed. */
function mark(text) {
	let h = 5381;
	for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
	return (h >>> 0).toString(36);
}

/** What stands for the card's picture: the site's cover, a file, or the first picture in the text. Empty when it has none. */
export function pictureRefOf(note) {
	const a = note && note.article;
	if (a && isWeb(a.image)) return a.image;
	const file = ((note && note.attachments) || []).find((f) => f && f.kind === "image");
	if (file) return `file:${file.id}`;
	const m = MD_PICTURE.exec((note && note.body) || "");
	return m ? m[1] : "";
}

/** The card's face, ready to send. `from` is the sharer's name; `image` a small data URL, or `imageUrl` a site's own cover. */
export function shareFace(note, { from = "", image = "", imageUrl = "" } = {}) {
	const a = note.article || null;
	const kind = cardType(note) || "note";
	return {
		kind,
		label: TYPE_LABEL[kind] || (kind === "note" ? "Note" : "Card"),
		title: (note.title || (a && a.title) || "").trim(),
		url: a && isWeb(a.url) ? a.url : "",
		source: (a && typeof a.source === "string" && a.source) || "",
		hook: (a && typeof a.hook === "string" && a.hook) || "",
		from: String(from || "").trim(),
		image,
		imageUrl,
	};
}

/** Whether there is anything to show: a title, a link or a picture. */
export function canShareNote(note) {
	const a = note && note.article;
	return !!(note && ((note.title || "").trim() || (a && (a.title || isWeb(a.url))) || pictureRefOf(note)));
}

/** A mark of what a link shows. It changes when the title, link, line or picture does, and not when the note's own writing does. */
export function faceRev(note) {
	const f = shareFace(note);
	return mark([f.title, f.url, f.hook, pictureRefOf(note)].join("\n"));
}

/** Whether the card has changed since this link (from the server's list) was made or last updated. */
export function changedSince(share, note) {
	return !!(share && note && share.rev && share.rev !== faceRev(note));
}

/** Time left on a link: whole numbers, plus a short and a long way to say it. */
export function timeLeft(expiresAt, now = Date.now()) {
	const total = Math.max(0, Math.floor((expiresAt - now) / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const pad = (n) => String(n).padStart(2, "0");
	return {
		total,
		over: total === 0,
		text: total < 60 ? "less than a minute" : `${h}h ${pad(m)}m`,
		clock: `${h}h ${pad(m)}m ${pad(s)}s`,
	};
}
