// Attachment bytes, browser metadata and bounded in-memory resources.
import { db, uid } from "../models/db.js";
import { kindOf, extensionOf } from "../models/attachments.js";
const PEAK_COUNT = 56;
// ---- object URLs ---------------------------------------------------------------
//
// One URL per stored blob for the life of the page, so re-rendering the thread
// doesn't mint (and leak) a new one every time.

const urls = new Map();
const blobs = new Map();
const blobLoads = new Map(), urlLoads = new Map(), epochs = new Map();
const urlSizes = new Map();
const MAX_BYTES = 32 * 1024 * 1024;
function trimBlobs() {
 let bytes = [...blobs.values()].reduce((sum, blob) => sum + blob.size, 0);
 for (const [id, blob] of blobs) {
  if (blobs.size <= 100 && bytes <= MAX_BYTES) break;
  blobs.delete(id); bytes -= blob.size;
 }
}
export function rememberBlob(id, blob) { blobs.delete(id); blobs.set(id, blob); trimBlobs(); }
export async function blobFor(id) {
 if (blobs.has(id)) { const blob = blobs.get(id); rememberBlob(id, blob); return blob; }
 if (!blobLoads.has(id)) {
  const epoch = epochs.get(id) || 0;
  const promise = db.getFile(id).then((row) => {
   if ((epochs.get(id) || 0) !== epoch) return null;
   if (row?.blob) rememberBlob(id, row.blob); return row?.blob || null;
  }).finally(() => blobLoads.delete(id));
  blobLoads.set(id, promise);
 }
 return blobLoads.get(id);
}
export async function urlFor(id) {
 if (urls.has(id)) { const url = urls.get(id); urls.delete(id); urls.set(id, url); return url; }
 if (!urlLoads.has(id)) {
  const epoch = epochs.get(id) || 0;
  urlLoads.set(id, blobFor(id).then((blob) => {
   if (!blob || (epochs.get(id) || 0) !== epoch) return null;
   const url = URL.createObjectURL(blob); urls.set(id, url); urlSizes.set(id, blob.size); return url;
  }).finally(() => urlLoads.delete(id)));
 }
 return urlLoads.get(id);
}
export function forget(id) {
 epochs.set(id, (epochs.get(id) || 0) + 1);
 if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
 urls.delete(id); urlSizes.delete(id); blobs.delete(id);
}
export function trimAttachmentCache(active = new Set()) {
 let bytes = [...urlSizes.values()].reduce((sum, value) => sum + value, 0);
 for (const [id, url] of urls) {
  if (urls.size <= 100 && bytes <= MAX_BYTES) break;
  if (active.has(url)) continue;
  bytes -= urlSizes.get(id) || 0; forget(id);
 }
 trimBlobs();
}
export const attachmentCacheStats = () => ({ urls: urls.size, blobs: blobs.size, bytes: [...urlSizes.values()].reduce((sum, value) => sum + value, 0) });

// ---- metadata -------------------------------------------------------------------

/** Peaks (0–1) of the decoded audio, one per bar, so the waveform is the real one. */
export async function audioPeaks(blob, count = PEAK_COUNT) {
	const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
	if (!Ctx) return null;
	try {
		// The context's own rate doesn't matter: decodeAudioData resamples to it.
		const ctx = new Ctx(1, 1, 22050);
		const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
		const ch = audio.numberOfChannels;
		const len = audio.length;
		const step = Math.max(1, Math.floor(len / count));
		const data = Array.from({ length: ch }, (_, i) => audio.getChannelData(i));
		const peaks = [];
		for (let b = 0; b < count; b++) {
			const start = b * step;
			const end = Math.min(len, start + step);
			let max = 0;
			for (let i = start; i < end; i += 4) {
				for (let c = 0; c < ch; c++) {
					const v = Math.abs(data[c][i]);
					if (v > max) max = v;
				}
			}
			peaks.push(max);
		}
		const top = Math.max(...peaks) || 1;
		return { peaks: peaks.map((p) => Math.round((p / top) * 100) / 100), duration: audio.duration };
	} catch (_) {
		return null;
	}
}

function mediaSize(blob, kind) {
	return new Promise((resolve) => {
		const url = URL.createObjectURL(blob);
		const done = (v) => {
			URL.revokeObjectURL(url);
			resolve(v);
		};
		if (kind === "image") {
			const img = new Image();
			img.onload = () => done({ w: img.naturalWidth, h: img.naturalHeight });
			img.onerror = () => done({});
			img.src = url;
		} else {
			const v = document.createElement("video");
			v.preload = "metadata";
			v.muted = true;
			v.onloadedmetadata = () => done({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
			v.onerror = () => done({});
			v.src = url;
		}
		setTimeout(() => done({}), 8000);
	});
}

// What a file really is, from its first bytes, for files that come in with
// no type or a vague one ("application/octet-stream" is what a browser sends
// for a picture whose type it didn't know, which is common when sharing an
// image from a website). "" when it isn't one of these.
const SIGNATURES = [
	["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
	["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
	["image/gif", (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46],
	["image/webp", (b, t) => t.slice(0, 4) === "RIFF" && t.slice(8, 12) === "WEBP"],
	["image/bmp", (b) => b[0] === 0x42 && b[1] === 0x4d],
	["image/avif", (b, t) => t.slice(4, 8) === "ftyp" && /^avi[fs]/.test(t.slice(8, 12))],
	["image/heic", (b, t) => t.slice(4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1)/.test(t.slice(8, 12))],
	["video/webm", (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3],
	["video/mp4", (b, t) => t.slice(4, 8) === "ftyp"],
	["audio/mpeg", (b, t) => t.slice(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
	["application/pdf", (b, t) => t.slice(0, 5) === "%PDF-"],
	["image/svg+xml", (b, t) => /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(t)],
];
const VAGUE_TYPE = /^(|application\/octet-stream|binary\/octet-stream|application\/x-download|image\/(jpg|pjpeg|x-png|jfif|pjp|\*)|image)$/i;

export async function sniffType(blob) {
	try {
		const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
		const text = String.fromCharCode(...head);
		for (const [type, test] of SIGNATURES) if (test(head, text)) return type;
	} catch (_) {
		/* unreadable: no guess */
	}
	return "";
}

const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp", "image/avif": "avif", "image/heic": "heic", "video/webm": "webm", "video/mp4": "mp4", "audio/mpeg": "mp3", "application/pdf": "pdf", "image/svg+xml": "svg" };

/**
 * The file with its real type when it came with none or a vague one, and an
 * extension on its name to match; otherwise the file as it is.
 */
export async function withRealType(file) {
	// Some social CDNs call a GIF (or looping clip) JPEG. Keep its real type.
	if (!VAGUE_TYPE.test(file.type || "") && file.type !== "image/jpeg") return file;
	const type = await sniffType(file);
	if (!type || type === file.type) return file;
	const ext = EXTENSIONS[type];
	let name = file.name || "Shared file";
	if (file.type === "image/jpeg" && ext) name = `${name.replace(/\.[a-z0-9]{2,5}$/i, "")}.${ext}`;
	if (!/\.[a-z0-9]{2,5}$/i.test(name) || /\.(bin|tmp|octet-stream)$/i.test(name)) name = `${name.replace(/\.(bin|tmp|octet-stream)$/i, "")}.${ext}`;
	return new File([file], name, { type, lastModified: file.lastModified });
}

/** Metadata for a File/Blob about to be attached. Doesn't store anything. */
export async function describe(file, id = uid()) {
	const name = file.name || "Untitled file";
	const type = file.type || "";
	const meta = { id, name, type, size: file.size, kind: kindOf(type, name) };
	// A type the browser claims to handle can still fail to open (an unusual
	// codec, a damaged file). Then it's just a file: a FileCard that downloads.
	if (meta.kind === "image" || meta.kind === "video") {
		const { w, h, duration } = await mediaSize(file, meta.kind);
		if (w && h) Object.assign(meta, { w, h });
		else meta.kind = "file";
		if (meta.kind === "video" && duration && isFinite(duration)) meta.duration = Math.round(duration * 10) / 10;
	} else if (meta.kind === "audio") {
		const out = await audioPeaks(file);
		if (out) Object.assign(meta, { peaks: out.peaks, duration: Math.round(out.duration * 10) / 10 });
		else meta.kind = "file";
	}
	return meta;
}

// ---- reading text files -----------------------------------------------------------
//
// Text-like files (notes, data, code, configs) open read-only in the file
// viewer. Known types and extensions count straight away; anything else is
// sniffed: if its start decodes as UTF-8 with no NUL bytes, it's text.

const TEXT_TYPES = /^(text\/|application\/(json|ld\+json|x-ndjson|xml|javascript|ecmascript|typescript|x-sh|x-shellscript|x-python|x-ruby|x-perl|x-php|sql|toml|yaml|x-yaml|graphql|x-tex|x-latex|x-subrip|ttml\+xml|x-httpd-php|xhtml\+xml|rss\+xml|atom\+xml|manifest\+json|geo\+json|x-ipynb\+json)$|image\/svg\+xml$)/i;
const TEXT_EXTS = new Set(
	"txt text md markdown mdx json jsonc json5 ndjson geojson ipynb csv tsv log xml svg html htm xhtml css scss sass less js mjs cjs jsx ts tsx vue svelte py rb go rs java kt kts swift c h cc cpp hpp cs fs php pl lua r dart scala sh bash zsh fish ps1 bat cmd sql yml yaml toml ini cfg conf env properties gitignore gitattributes editorconfig dockerfile makefile gradle srt vtt ass ssa sbv lrc ttml dfxp tex bib rst adoc org diff patch lock".split(" "),
);
// Formats that are never text, whatever their first bytes look like.
const BINARY_EXTS = new Set(
	"doc docx xls xlsx ppt pptx odt ods odp pdf epub zip rar 7z gz tgz bz2 xz tar apk ipa exe msi dmg iso bin dll so jar class wasm sqlite sqlite3 db psd ai sketch fig key pages numbers ttf otf woff woff2 heic raw".split(" "),
);
export const TEXT_LIMIT = 1024 * 1024; // show up to 1 MB; download for the rest

/** true: known text; false: known binary; null: unknown, sniff the bytes. */
function textByName(meta) {
	if (TEXT_TYPES.test(meta.type || "")) return true;
	const ext = ((/\.([a-z0-9]+)$/i.exec(meta.name || "") || [])[1] || "").toLowerCase();
	if (BINARY_EXTS.has(ext)) return false;
	if (TEXT_EXTS.has(ext || (meta.name || "").toLowerCase())) return true;
	return null;
}

async function looksLikeText(blob) {
	const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
	if (head.includes(0)) return false;
	try {
		// A multi-byte character may be cut at the 4 KB edge; drop up to 3 bytes.
		new TextDecoder("utf-8", { fatal: true }).decode(head.length === 4096 ? head.slice(0, -3) : head);
		return true;
	} catch (_) {
		return false;
	}
}

/** The file's text if it is a text file ({ text, truncated }), else null. Null too if it isn't here. */
export async function readText(meta) {
	const blob = await blobFor(meta.id);
	if (!blob) return null;
	const known = textByName(meta);
	if (known === false || (known === null && !(await looksLikeText(blob)))) return null;
	const truncated = blob.size > TEXT_LIMIT;
	let text = await (truncated ? blob.slice(0, TEXT_LIMIT) : blob).text();
	// One-line JSON (minified) reads better laid out; anything else stays as it was written.
	if (!truncated && /json$/i.test(extensionOf(meta.name, meta.type)) && !text.trim().includes("\n")) {
		try {
			text = JSON.stringify(JSON.parse(text), null, 2);
		} catch (_) {
			/* not valid JSON: show it as it is */
		}
	}
	return { text, truncated };
}




export const cachedURL = (id) => urls.get(id);
