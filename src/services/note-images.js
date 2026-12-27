// Fetch image bytes selected by the download controller. Every picture saves
// as a PNG (utils/png.js), the ZIP's too.
import { imageBlob } from "../utils/image-compress.js";
import { pngFile, withOwnNames } from "../utils/png.js";
import * as attFiles from "./attachments.js";
import { noteFileName } from "../models/note-text.js";
import { report } from "../models/problems.js";

const notPng = (e) => report("A picture could not be made a PNG, so it saved as it was", e, { level: "warn", part: "Files" });

/** A note's pictures as [{ name, blob }], skipping any the browser can't fetch. */
export async function noteImageBlobs(n, sources = []) {
	const files = (n.attachments || []).filter((a) => a.kind === "image");
	const base = noteFileName(n);
	const many = sources.length + files.length > 1;
	const out = [];
	for (const [i, src] of sources.entries()) {
		try {
			const { blob, ext } = await imageBlob(src);
			out.push(await pngFile(blob, `${many ? `${base}-${i + 1}` : base}.${ext}`, notPng));
		} catch (_) {
			/* a linked picture that can't be fetched; the rest still save */
		}
	}
	for (const meta of files) {
		const blob = await attFiles.blobFor(meta.id);
		if (blob) out.push(await pngFile(blob, meta.name, notPng));
	}
	return withOwnNames(out);
}
