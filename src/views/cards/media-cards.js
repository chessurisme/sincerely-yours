// Cards for things that play or read: a video kept in the note, a CD for a
// song or a recording, a document for a PDF, and a page of text for an
// article with no pictures. Videos and sounds don't play from the card on a
// tap (that opens it); a double-click previews them in place
// (controllers/card-preview.js), as the hint over them says.
import * as att from "../../models/attachments.js";
import { soloFile } from "../../models/note.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { playBadge } from "./media.js";

/** The layer over a card that can preview: what a tap and a double-click do. */
export function previewHint() {
	const hint = document.createElement("span");
	hint.className = "card__hint";
	hint.setAttribute("aria-hidden", "true");
	hint.textContent = "Click to open · Double-click to preview";
	return hint;
}

/** A video kept in the note: its first frame with the play mark, at its own shape. */
export function localVideoEl(n) {
	const meta = soloFile(n);
	const media = document.createElement("div");
	media.className = "card__video card__video--file";
	if (meta.w && meta.h) media.style.setProperty("--ratio", `${meta.w} / ${meta.h}`);
	const video = document.createElement("video");
	video.className = "card__image card__video-frame";
	video.preload = "metadata";
	video.muted = true;
	video.playsInline = true;
	video.disablePictureInPicture = true;
	att.urlFor(meta.id).then((url) => {
		// "#t=0.1" makes the browser paint the first frame as the poster.
		if (url) video.src = url + "#t=0.1";
		else att.whenHere(meta.id, video, (later) => later && (video.src = later + "#t=0.1"));
	});
	media.append(video, playBadge(), previewHint());
	return media;
}

/**
 * A CD: the artwork printed on the disc (a song's cover), or a plain silver
 * disc. It turns slowly while pointed at, and while it plays.
 */
export function cdEl(art = "") {
	const wrap = document.createElement("div");
	wrap.className = `cd${art ? "" : " cd--silver"}`;
	const disc = document.createElement("div");
	disc.className = "cd__disc";
	if (art) disc.style.setProperty("--art", `url("${art.replace(/["\\\n]/g, "")}")`);
	disc.append(Object.assign(document.createElement("span"), { className: "cd__shine" }), Object.assign(document.createElement("span"), { className: "cd__hub" }));
	// The light's glare stays put while the disc turns under it.
	const glare = Object.assign(document.createElement("span"), { className: "cd__glare" });
	wrap.append(disc, glare, previewHint());
	return wrap;
}

/** A document: a sheet of paper with its name set on it and the PDF mark. */
export function documentCardEl(n) {
	const file = soloFile(n);
	const name = (n.title || (n.article && n.article.title) || (file && file.name) || "Document").replace(/\.pdf$/i, "");
	const sheet = document.createElement("div");
	sheet.className = "doc-card";
	const title = Object.assign(document.createElement("span"), { className: "doc-card__title", textContent: name });
	const lines = document.createElement("span");
	lines.className = "doc-card__lines";
	lines.setAttribute("aria-hidden", "true");
	for (let i = 0; i < 7; i++) lines.append(document.createElement("i"));
	const from = n.article ? n.article.source : file && file.size ? att.sizeLabel(file.size) : "";
	const foot = Object.assign(document.createElement("span"), { className: "doc-card__foot" });
	foot.append(Object.assign(document.createElement("span"), { className: "doc-card__badge", textContent: "PDF" }));
	if (from) foot.append(Object.assign(document.createElement("span"), { className: "doc-card__from", textContent: from }));
	sheet.append(title, lines, foot);
	return sheet;
}

/** An article with no pictures: its opening text, set small, as a picture of the page. */
export function textPageEl(n) {
	const page = document.createElement("div");
	page.className = "text-page";
	page.setAttribute("aria-hidden", "true");
	// Enough of the text to fill the card; headings and lists keep their look.
	const text = (n.body || "").slice(0, 2400).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
	page.innerHTML = markdownToCardHTML(text);
	page.querySelectorAll("a, img, input, iframe").forEach((x) => x.replaceWith(...(x.tagName === "A" ? x.childNodes : [])));
	return page;
}
