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

// What kind of file an extension is, so a file the app can't show still says
// what it is ("ZIP archive") and wears its family's color.
const FAMILIES = {
	archive: ["Archive", "zip rar 7z gz tgz tar.gz tar.bz2 tar.xz bz2 xz tar zst lz cab"],
	doc: ["Document", "doc docx odt rtf pages wpd"],
	sheet: ["Spreadsheet", "xls xlsx xlsm ods csv tsv numbers"],
	slides: ["Presentation", "ppt pptx odp key"],
	pdf: ["PDF document", "pdf"],
	book: ["E-book", "epub mobi azw azw3 fb2 djvu cbz cbr"],
	app: ["App installer", "apk aab ipa exe msi dmg pkg deb rpm appimage jar xapk"],
	disk: ["Disk image", "iso img vhd vmdk"],
	code: ["Code", "js mjs cjs ts jsx tsx py rb go rs java kt swift c h cpp cs php sh bat ps1 sql html css scss json xml yml yaml toml ini"],
	text: ["Text file", "txt md markdown log rtf srt vtt ass"],
	font: ["Font", "ttf otf woff woff2"],
	design: ["Design file", "psd ai sketch fig xd indd afdesign svg"],
	data: ["Database", "sqlite sqlite3 db mdb accdb"],
	image: ["Picture", "png jpg jpeg gif webp avif bmp heic heif tif tiff raw cr2 nef ico"],
	video: ["Video", "mp4 mov mkv webm avi m4v wmv"],
	audio: ["Sound", "mp3 m4a wav flac ogg opus aac wma"],
};
const FAMILY_OF = new Map();
for (const [family, [, exts]] of Object.entries(FAMILIES)) for (const ext of exts.split(" ")) if (!FAMILY_OF.has(ext)) FAMILY_OF.set(ext, family);

/**
 * The file's family and how to say it: { family: "archive", label: "ZIP archive" }.
 * A family the app doesn't know is "other", said as "ZIP file" (or just "File").
 */
export function fileKind(name = "", type = "") {
	const ext = extensionOf(name, type);
	const family = FAMILY_OF.get(ext.toLowerCase()) || (type === "application/pdf" ? "pdf" : "other");
	if (family === "other") return { family, label: ext === "FILE" ? "File" : `${ext} file` };
	const word = FAMILIES[family][0];
	if (family === "pdf" || ext === "FILE") return { family, label: word };
	return { family, label: `${ext} ${word.charAt(0).toLowerCase()}${word.slice(1)}` };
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
