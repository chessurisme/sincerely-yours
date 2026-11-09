// A note's pictures as files, for sharing and downloading.
import { imageBlob } from "../utils/image-compress.js";
import { markdownToCardHTML } from "../utils/markdown.js";
import * as att from "./attachments.js";
import { noteFileName } from "./note-text.js";
import { DATA_IMAGE_RE } from "./note.js";

/** The note's pasted images as File objects, ready for navigator.share. */
export function noteImageFiles(n) {
	const files = [];
	for (const [, url] of n.body.matchAll(DATA_IMAGE_RE)) {
		const m = /^data:(image\/[\w.+-]+)(;base64)?,(.*)$/s.exec(url);
		if (!m) continue;
		try {
			const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
			const bytes = new Uint8Array(raw.length);
			for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
			const ext = m[1].split("/")[1].replace("svg+xml", "svg").replace("jpeg", "jpg");
			files.push(new File([bytes], `sincerely-yours-${files.length + 1}.${ext}`, { type: m[1] }));
		} catch (_) {
			/* skip a malformed image */
		}
	}
	return files;
}

/** The pictures in a note's text (pasted or linked), as image sources. */
export function noteImageSources(n) {
	// Most notes have no picture: no need to draw the whole note to find out.
	if (!n.body || (!n.body.includes("![") && !/<img/i.test(n.body))) return [];
	const box = document.createElement("div");
	box.innerHTML = markdownToCardHTML(n.body);
	return Array.from(box.querySelectorAll("img[src]")).map((img) => img.getAttribute("src")).filter((src) => /^(data:image\/|https?:|blob:)/.test(src));
}

/** A note's pictures as [{ name, blob }], skipping any the browser can't fetch. */
export async function noteImageBlobs(n) {
	const sources = noteImageSources(n);
	const files = (n.attachments || []).filter((a) => a.kind === "image");
	const base = noteFileName(n);
	const many = sources.length + files.length > 1;
	const out = [];
	for (const [i, src] of sources.entries()) {
		try {
			const { blob, ext } = await imageBlob(src);
			out.push({ name: `${many ? `${base}-${i + 1}` : base}.${ext}`, blob });
		} catch (_) {
			/* a linked picture that can't be fetched; the rest still save */
		}
	}
	for (const meta of files) {
		const blob = await att.blobFor(meta.id);
		if (blob) out.push({ name: meta.name, blob });
	}
	return out;
}
