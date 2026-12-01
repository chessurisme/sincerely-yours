// Attachment metadata and reachability. No DOM or file I/O.
export function kindOf(type = "", name = "") {
	if (/^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon)$/.test(type)) return "image";
	if (type.startsWith("video/")) return "video";
	if (type.startsWith("audio/")) return "audio";
	if (!type && /\.(png|jpe?g|gif|webp|avif)$/i.test(name)) return "image";
	return "file";
}

// The last extension (up to 10 characters, e.g. ".sqlite3"), or a two-part one
// for compressed archives (".tar.gz").
const EXT_RE = /\.((?:tar\.)?[a-z0-9]{1,10})$/i;

/** "DOCX" from "Resume.docx"; falls back to the MIME subtype, then "FILE". */
export function extensionOf(name = "", type = "") {
	const m = EXT_RE.exec(name);
	if (m) return m[1].toUpperCase();
	const sub = (type.split("/")[1] || "").replace(/^x-|\+.*$/g, "");
	return (sub && sub.length <= 6 ? sub : "file").toUpperCase();
}

/** The name without its extension, for the FileCard label. */
export function baseName(name = "") {
	return name.replace(EXT_RE, "") || name || "Untitled file";
}

/** Keep only well-formed attachment metadata (backups, imports). */
export function normalizeAttachments(list) {
	if (!Array.isArray(list)) return [];
	return list
		.filter((a) => a && typeof a.id === "string" && /^[\w-]{1,100}$/.test(a.id) && typeof a.name === "string")
		.map((a) => {
			const type = typeof a.type === "string" ? a.type : "";
			const out = { id: a.id, name: a.name, type, size: Number(a.size) || 0, kind: ["image", "video", "audio", "file"].includes(a.kind) ? a.kind : kindOf(type, a.name) };
			if (Number(a.w) > 0 && Number(a.h) > 0) Object.assign(out, { w: Number(a.w), h: Number(a.h) });
			if (Number(a.duration) > 0) out.duration = Number(a.duration);
			if (Array.isArray(a.peaks)) out.peaks = a.peaks.slice(0, 256).map((p) => Math.min(1, Math.max(0, Number(p) || 0)));
			return out;
		});
}

/** Every attachment that belongs to these notes, by id. */
export function attachmentIndex(notes) {
	const out = new Map();
	for (const n of notes) for (const a of n.attachments || []) out.set(a.id, a);
	return out;
}
