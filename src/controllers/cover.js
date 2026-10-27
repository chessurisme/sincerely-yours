// Changing a link card's cover picture.
import * as att from "../models/attachments.js";
import { db } from "../models/db.js";
import { coverCandidates } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { imageAsDataURL } from "../services/link-cards/image-data.js";
import { fileToDataURL } from "../utils/image-compress.js";
import { imageEl } from "../views/cards/media.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { fillArticleParts } from "../views/reader/article.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

export function chooseCover(n) {
	// The picture the cover was picked from (its address); the cover itself may be a saved copy.
	const current = n.article.coverSource ?? n.article.image;
	const candidates = coverCandidates(n);
	const grid = document.createElement("div");
	grid.className = "cover-pick";
	const tile = (label, child, onPick, selected = false) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = `cover-pick__tile${selected ? " cover-pick__tile--current" : ""}`;
		b.setAttribute("aria-label", label);
		if (selected) b.setAttribute("aria-current", "true");
		b.append(child);
		b.addEventListener("click", async () => {
			hideSheet();
			await onPick();
		});
		return b;
	};
	const gallery = document.createElement("span");
	gallery.className = "cover-pick__gallery";
	gallery.innerHTML = `<svg class="icon"><use href="#i-image" /></svg><span>Gallery</span>`;
	grid.append(tile("Choose from your gallery", gallery, pickCoverFromDevice.bind(null, n)));
	// A cover from the gallery isn't among the article's pictures: show it too, as the current one.
	if (current && !candidates.includes(current)) {
		grid.append(tile("Current cover", imageEl({ src: n.article.image, alt: "" }, "cover-pick__image"), () => {}, true));
	}
	candidates.forEach((src, i) => {
		const img = imageEl({ src, alt: "" }, "cover-pick__image");
		img.loading = "lazy";
		// A product's option shows from the copy kept in the note, and says which it is.
		const slide = slideFor(n, src);
		if (slide && slide.fileId) att.urlFor(slide.fileId).then((url) => url && (img.src = url));
		const label = i === 0 ? "The site's cover" : slide ? `Option: ${slide.caption || i}` : `Picture ${i} in the article`;
		grid.append(tile(label, img, () => setCover(n, src, i === 0 ? undefined : src), src === current));
	});
	const product = n.article.type === "product";
	showSheet({ title: "Change Cover", text: product ? "Pick a picture of the product or one of its options, or one of your own." : "Pick a picture from the article, or one of your own.", content: grid });
}

/** The product option whose picture is `src`, or null. */
function slideFor(n, src) {
	return (Array.isArray(n.article.slides) && n.article.slides.find((s) => s && s.src === src)) || null;
}

/** A product option's picture from the copy kept in the note, as a data URL; or "". */
async function slideDataURL(n, src) {
	const slide = slideFor(n, src);
	const blob = slide && slide.fileId ? await att.blobFor(slide.fileId) : null;
	if (!blob) return "";
	try {
		return await fileToDataURL(new File([blob], "cover", { type: blob.type }));
	} catch (_) {
		return "";
	}
}

function pickCoverFromDevice(n) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = "image/*";
	input.addEventListener("change", async () => {
		const file = input.files[0];
		if (file) await setCover(n, await fileToDataURL(file), "");
	});
	input.click();
}

/** Make `src` the card's cover; `source` is the article picture it came from ("" for the gallery, undefined for the site's own cover). */
async function setCover(n, src, source) {
	const cur = state.notes.find((x) => x.id === n.id);
	if (!cur || !cur.article) return;
	const original = cur.article.originalImage ?? cur.article.image;
	// Kept in the note when the picture can be read, so the card shows offline.
	const image = src === original || src.startsWith("data:") ? src : (await slideDataURL(cur, src)) || (await imageAsDataURL(src)) || src;
	const article = { ...cur.article, image, originalImage: original };
	if (source) article.coverSource = source;
	else delete article.coverSource;
	const updated = { ...cur, article, updatedAt: new Date().toISOString() };
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
	markDirty();
	renderThread({ keepScroll: true });
	if (session.note && session.note.id === updated.id) {
		session.note = updated;
		fillArticleParts(updated);
	}
	toast("Cover changed");
}
