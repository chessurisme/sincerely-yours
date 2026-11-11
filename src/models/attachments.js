// Attachment cards: files added to a note from the composer or shared into the
// app. A note keeps light metadata in `note.attachments`
// ([{ id, name, type, size, kind, w, h, peaks }]); the bytes live in the
// IndexedDB `files` store under the same id (see db.js) and back up to Drive
// as one file each (see pushFiles in services/drive-sync.js and fetchFiles in controllers/file-restore.js).
//
// Four card kinds, after the design mockups:
//   image  ImageCard: the picture itself, rounded, no frame
//   video  VideoCard: first frame with a round play button
//   audio  AudioCard: a wide pill with a play button and the real waveform
//   file   FileCard:  extension badge + name; tapping opens the file viewer
//          (subtitle files get a SubtitleCard: a small screen playing their lines)
import { parseSubtitles, isSubtitleName, subtitlesLength, timecode } from "../utils/subtitles.js";
import { db, uid } from "./db.js";

const PEAK_COUNT = 56;

/** Which card a file gets. Only formats this browser can actually play count as media. */
export function kindOf(type = "", name = "") {
	const probe = (tag) => {
		try {
			return !!type && document.createElement(tag).canPlayType(type) !== "";
		} catch (_) {
			return false;
		}
	};
	if (/^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon)$/.test(type)) return "image";
	if (type.startsWith("video/") && probe("video")) return "video";
	if (type.startsWith("audio/") && probe("audio")) return "audio";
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

// ---- object URLs ---------------------------------------------------------------
//
// One URL per stored blob for the life of the page, so re-rendering the thread
// doesn't mint (and leak) a new one every time.

const urls = new Map(); // id -> object URL
const blobs = new Map(); // id -> Blob, for files added this session

export function rememberBlob(id, blob) {
	blobs.set(id, blob);
}

export async function blobFor(id) {
	if (blobs.has(id)) return blobs.get(id);
	const row = await db.getFile(id).catch(() => null);
	if (row && row.blob) blobs.set(id, row.blob);
	return row ? row.blob : null;
}

export async function urlFor(id) {
	if (urls.has(id)) return urls.get(id);
	const blob = await blobFor(id);
	if (!blob) return null;
	const url = URL.createObjectURL(blob);
	urls.set(id, url);
	return url;
}

export function forget(id) {
	if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
	urls.delete(id);
	blobs.delete(id);
}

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

/** Keep only well-formed attachment metadata (backups, imports). */
export function normalizeAttachments(list) {
	if (!Array.isArray(list)) return [];
	return list
		.filter((a) => a && typeof a.id === "string" && typeof a.name === "string")
		.map((a) => {
			const type = typeof a.type === "string" ? a.type : "";
			const out = { id: a.id, name: a.name, type, size: Number(a.size) || 0, kind: ["image", "video", "audio", "file"].includes(a.kind) ? a.kind : kindOf(type, a.name) };
			if (Number(a.w) > 0 && Number(a.h) > 0) Object.assign(out, { w: Number(a.w), h: Number(a.h) });
			if (Number(a.duration) > 0) out.duration = Number(a.duration);
			if (Array.isArray(a.peaks)) out.peaks = a.peaks.slice(0, 256).map((p) => Math.min(1, Math.max(0, Number(p) || 0)));
			return out;
		});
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

export function sizeLabel(bytes) {
	return fmtSize(bytes);
}

// ---- download -------------------------------------------------------------------

/** Save the original file, with its own name and type. */
export async function download(meta) {
	const blob = await blobFor(meta.id);
	if (!blob) return false;
	const file = blob.type || !meta.type ? blob : new Blob([blob], { type: meta.type });
	const url = URL.createObjectURL(file);
	const a = document.createElement("a");
	a.href = url;
	a.download = meta.name;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
	return true;
}

// ---- cards ----------------------------------------------------------------------

const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z"/></svg>`;
const PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/></svg>`;

const fmtTime = (s) => {
	if (!isFinite(s) || s < 0) s = 0;
	const m = Math.floor(s / 60);
	return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

function fmtSize(bytes) {
	if (!bytes) return "";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let i = 0;
	let n = bytes;
	while (n >= 1024 && i < units.length - 1) {
		n /= 1024;
		i++;
	}
	return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

function el(tag, cls, attrs = {}) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
	return e;
}

/** Attach the stored file's URL once it's known; mark the card missing if it
 *  isn't here yet, and fill it in place if the file comes down later. */
function withURL(card, meta, apply) {
	urlFor(meta.id).then((url) => {
		if (url) return apply(url);
		card.classList.add("att--missing");
		if (coming.has(meta.id)) markComing(card);
		whenHere(meta.id, card, (later) => {
			unmarkComing(card);
			if (!later) return;
			card.classList.remove("att--missing");
			apply(later);
		});
	});
}

// ---- files on their way --------------------------------------------------------
//
// While a sync brings files down from Drive (see fetchFiles in controllers/file-restore.js), their
// cards show as skeletons with a rainbow ring and "Fetching…", and fill in
// place the moment each file lands. A card that scrolls near the screen asks
// for its file to come next.

const coming = new Set(); // ids queued for download
const waiters = new Map(); // id -> [{ node, fn }] waiting for that file
let wantSoon = () => {};
const nearScreen =
	typeof IntersectionObserver === "function"
		? new IntersectionObserver(
				(entries) => {
					for (const e of entries) {
						if (!e.isIntersecting) continue;
						nearScreen.unobserve(e.target);
						wantSoon(e.target.dataset.att);
					}
				},
				{ rootMargin: "600px 0px" },
		  )
		: null;

/** `fn(id)` runs when a waiting card comes near the screen. */
export function onWantSoon(fn) {
	wantSoon = fn;
}

/** Run `fn(url)` once file `id` comes down (`fn(null)` if it gives up), for as long as `node` is on the page. */
export function whenHere(id, node, fn) {
	const list = (waiters.get(id) || []).filter((w) => w.node.isConnected);
	list.push({ node, fn });
	waiters.set(id, list);
}

function markComing(card) {
	card.classList.add("att--coming");
	if (!card.querySelector(".att__coming")) {
		const word = el("span", "att__coming");
		word.textContent = "Fetching…";
		card.append(word);
	}
	if (nearScreen) nearScreen.observe(card);
}

function unmarkComing(card) {
	card.classList.remove("att--coming");
	const word = card.querySelector(".att__coming");
	if (word) word.remove();
	if (nearScreen) nearScreen.unobserve(card);
}

/** These files are on their way: cards already showing for them turn to skeletons. */
export function expect(ids) {
	for (const id of ids) coming.add(id);
	document.querySelectorAll(".att--missing[data-att]").forEach((card) => {
		if (coming.has(card.dataset.att)) markComing(card);
	});
}

/** File `id` came down (`ok`) or gave up for now: fill or settle the cards waiting for it. */
export async function landed(id, ok) {
	coming.delete(id);
	const list = waiters.get(id) || [];
	waiters.delete(id);
	const url = ok ? await urlFor(id) : null;
	for (const { node, fn } of list) if (node.isConnected) fn(url);
}

// A picture that isn't here (not on this device yet, or it won't open): a
// quiet picture mark on the card, never the browser's broken-image icon.
const NO_PICTURE = '<svg class="att__none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>';

/**
 * A picture's card. The picture stays hidden until it has loaded, over a
 * skeleton that shines while it loads (att--loaded once it's in, att--broken
 * if it won't open); a picture whose shape wasn't known takes its own once in.
 */
function imageCard(meta, preview) {
	const card = el("figure", "att att--image");
	if (meta.w && meta.h) card.style.setProperty("--ratio", `${meta.w} / ${meta.h}`);
	// Loads when it comes near the screen (the skeleton shows till then).
	const img = el("img", "att__img", { alt: meta.name, draggable: "false", loading: "lazy", decoding: "async" });
	img.addEventListener("load", () => {
		card.classList.remove("att--broken");
		card.classList.add("att--loaded");
		if (!(meta.w && meta.h) && img.naturalWidth && img.naturalHeight) card.style.setProperty("--ratio", `${img.naturalWidth} / ${img.naturalHeight}`);
	});
	img.addEventListener("error", () => {
		if (img.getAttribute("src")) card.classList.add("att--broken");
	});
	card.insertAdjacentHTML("beforeend", NO_PICTURE);
	card.append(img);
	withURL(card, meta, (url) => {
		if (preview) import("../services/card-thumbs.js").then(({ cardPicture }) => cardPicture(img, url, meta)).catch(() => (img.src = url));
		else img.src = url;
	});
	return card;
}

function videoCard(meta) {
	const card = el("figure", "att att--video");
	if (meta.w && meta.h) card.style.setProperty("--ratio", `${meta.w} / ${meta.h}`);
	const video = el("video", "att__video", { preload: "metadata", playsinline: "" });
	video.playsInline = true;
	const btn = el("button", "att__play att__play--round", { type: "button", "aria-label": `Play ${meta.name}` });
	btn.innerHTML = PLAY;
	card.append(video, btn);
	// "#t=0.1" makes the browser paint the first frame as the poster.
	withURL(card, meta, (url) => (video.src = url + "#t=0.1"));
	btn.addEventListener("click", (e) => {
		e.stopPropagation();
		if (!video.src) return;
		card.classList.add("att--playing");
		video.controls = true;
		video.play().catch(() => {});
	});
	video.addEventListener("ended", () => {
		card.classList.remove("att--playing");
		video.controls = false;
	});
	return card;
}

function waveform(peaks) {
	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	const n = peaks.length;
	const W = n * 4;
	svg.setAttribute("viewBox", `0 0 ${W} 32`);
	svg.setAttribute("preserveAspectRatio", "none");
	svg.setAttribute("class", "att__wave");
	svg.setAttribute("aria-hidden", "true");
	peaks.forEach((p, i) => {
		const h = Math.max(3, p * 30);
		const r = document.createElementNS(ns, "rect");
		r.setAttribute("x", String(i * 4 + 0.6));
		r.setAttribute("y", String((32 - h) / 2));
		r.setAttribute("width", "2.8");
		r.setAttribute("height", String(h));
		r.setAttribute("rx", "1.4");
		svg.append(r);
	});
	return svg;
}

let playingAudio = null; // only one recording plays at a time

/** Pause whatever recording is playing (its card is about to go away). */
export function stopAudio() {
	if (playingAudio) playingAudio.pause();
	playingAudio = null;
}

function audioCard(meta) {
	const card = el("div", "att att--audio");
	const btn = el("button", "att__play", { type: "button", "aria-label": `Play ${meta.name}` });
	btn.innerHTML = PLAY;
	const track = el("div", "att__track");
	const peaks = meta.peaks && meta.peaks.length ? meta.peaks : new Array(PEAK_COUNT).fill(0.08);
	const wave = waveform(peaks);
	const played = waveform(peaks);
	played.classList.add("att__wave--played");
	track.append(wave, played);
	const time = el("span", "att__time");
	time.textContent = fmtTime(meta.duration || 0);
	card.append(btn, track, time);
	card.setAttribute("aria-label", meta.name);
	card.title = meta.name;

	const audio = new Audio();
	audio.preload = "none";
	withURL(card, meta, (url) => (audio.src = url));
	const setPlaying = (on) => {
		card.classList.toggle("att--playing", on);
		btn.innerHTML = on ? PAUSE : PLAY;
		btn.setAttribute("aria-label", `${on ? "Pause" : "Play"} ${meta.name}`);
	};
	btn.addEventListener("click", (e) => {
		e.stopPropagation();
		if (!audio.src) return;
		if (audio.paused) {
			if (playingAudio && playingAudio !== audio) playingAudio.pause();
			playingAudio = audio;
			audio.play().catch(() => setPlaying(false));
		} else audio.pause();
	});
	audio.addEventListener("play", () => setPlaying(true));
	audio.addEventListener("pause", () => setPlaying(false));
	audio.addEventListener("timeupdate", () => {
		const d = audio.duration || meta.duration || 0;
		const p = d ? audio.currentTime / d : 0;
		played.style.clipPath = `inset(0 ${100 - p * 100}% 0 0)`;
		time.textContent = fmtTime(audio.paused && !audio.currentTime ? d : audio.currentTime);
	});
	audio.addEventListener("ended", () => {
		played.style.clipPath = "inset(0 100% 0 0)";
		time.textContent = fmtTime(audio.duration || meta.duration || 0);
	});
	// Tap the waveform to jump there.
	track.addEventListener("click", (e) => {
		e.stopPropagation();
		const d = audio.duration || meta.duration;
		if (!audio.src || !d) return;
		const r = track.getBoundingClientRect();
		audio.currentTime = ((e.clientX - r.left) / r.width) * d;
		if (audio.paused) btn.click();
	});
	return card;
}

function fileCard(meta) {
	const card = el("button", "att att--file", { type: "button", title: meta.name });
	const badge = el("span", "att__ext");
	badge.textContent = extensionOf(meta.name, meta.type);
	const name = el("span", "att__name");
	name.textContent = baseName(meta.name);
	card.append(badge, name);
	card.setAttribute("aria-label", `Open ${meta.name}${meta.size ? ", " + fmtSize(meta.size) : ""}`);
	card.dataset.download = meta.id;
	withURL(card, meta, () => {});
	return card;
}

// A subtitle file (.srt, .vtt, .ass, …): a little cinema screen showing one of
// its lines the way subtitles look, with its timecode, and how many lines and
// how long it runs underneath. Pointing at it plays the lines one by one.
function subtitleCard(meta) {
	const card = el("button", "att att--subs", { type: "button", title: meta.name });
	const screen = el("span", "att__screen", { "aria-hidden": "true" });
	const time = el("span", "att__subs-time");
	const fmt = el("span", "att__subs-ext");
	fmt.textContent = extensionOf(meta.name, meta.type);
	const line = el("span", "att__subs-line");
	line.textContent = "· · ·";
	screen.append(time, fmt, line);
	const foot = el("span", "att__subs-foot");
	const name = el("span", "att__name");
	name.textContent = baseName(meta.name);
	const info = el("span", "att__subs-info");
	info.textContent = "Subtitles";
	foot.append(name, info);
	card.append(screen, foot);
	card.setAttribute("aria-label", `Open subtitles ${meta.name}`);
	card.dataset.download = meta.id;

	let cues = [];
	let at = 0;
	let timer = 0;
	const show = (i) => {
		const c = cues[i];
		if (!c) return;
		line.classList.remove("is-in");
		void line.offsetWidth;
		line.textContent = c.text;
		line.classList.add("is-in");
		time.textContent = timecode(c.start);
	};
	withURL(card, meta, () =>
		readText(meta).then((read) => {
			cues = read ? parseSubtitles(read.text, meta.name) : [];
			if (!cues.length) {
				line.textContent = "No lines found";
				info.textContent = "Subtitles";
				return;
			}
			// A line from the first part that's long enough to read like a scene.
			const early = cues.slice(0, Math.min(cues.length, 40));
			at = Math.max(0, cues.indexOf(early.find((c) => c.text.length > 18 && c.text.length < 90) || early[0]));
			show(at);
			const n = cues.length;
			info.textContent = `${n.toLocaleString()} line${n === 1 ? "" : "s"} · ${timecode(subtitlesLength(cues))}`;
		}),
	);
	const play = () => {
		if (timer || cues.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		timer = setInterval(() => {
			at = (at + 1) % cues.length;
			show(at);
		}, 1700);
	};
	const stop = () => {
		clearInterval(timer);
		timer = 0;
	};
	card.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && play());
	card.addEventListener("pointerleave", stop);
	card.addEventListener("focus", play);
	card.addEventListener("blur", stop);
	return card;
}

/** The card for one attachment. */
export function attachmentEl(meta, { preview = false } = {}) {
	const card =
		meta.kind === "image"
			? imageCard(meta, preview)
			: meta.kind === "video"
				? videoCard(meta)
				: meta.kind === "audio"
					? audioCard(meta)
					: isSubtitleName(meta.name)
						? subtitleCard(meta)
						: fileCard(meta);
	card.dataset.att = meta.id;
	card.dataset.kind = meta.kind;
	return card;
}

/** A stack (thread) or a wrapping row (reader, composer) of attachment cards. */
export function attachmentsEl(list, cls = "atts", options) {
	const box = el("div", cls);
	list.forEach((meta) => box.append(attachmentEl(meta, options)));
	return box;
}

/** Every attachment that belongs to these notes, by id. */
export function attachmentIndex(notes) {
	const out = new Map();
	for (const n of notes) for (const a of n.attachments || []) out.set(a.id, a);
	return out;
}
