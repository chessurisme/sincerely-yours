// Convert embedded data pictures to shareable files; no DOM or I/O.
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
