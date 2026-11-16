// Fetch image bytes selected by the download controller.
import { imageBlob } from "../utils/image-compress.js";
import * as attFiles from "./attachments.js";
import { noteFileName } from "../models/note-text.js";
/** A note's pictures as [{ name, blob }], skipping any the browser can't fetch. */
export async function noteImageBlobs(n, sources = []) {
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
		const blob = await attFiles.blobFor(meta.id);
		if (blob) out.push({ name: meta.name, blob });
	}
	return out;
}
