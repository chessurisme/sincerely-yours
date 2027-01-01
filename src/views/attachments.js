// Attachment markup, playback controls and file-arrival presentation.
import { parseSubtitles, isSubtitleName, subtitlesLength, timecode } from "../utils/subtitles.js";
import { baseName, extensionOf, fileKind } from "../models/attachments.js";
import { blobFor, urlFor, readText } from "../services/attachments.js";
import { reduceMotion } from "./media-queries.js";
import { markLong } from "./long-picture.js";
import { pngFile } from "../utils/png.js";
import { report } from "../models/problems.js";
const PEAK_COUNT = 56;

// ---- download -------------------------------------------------------------------

const notPng = (e) => report("A picture could not be made a PNG, so it saved as it was", e, { level: "warn", part: "Files" });

/** Save the original file, with its own name and type; a picture saves as a PNG. */
export async function download(meta) {
	const blob = await blobFor(meta.id);
	if (!blob) return false;
	const typed = blob.type || !meta.type ? blob : new Blob([blob], { type: meta.type });
	const isPicture = meta.kind === "image" || /^image\//.test(typed.type);
	const { blob: file, name } = isPicture ? await pngFile(typed, meta.name, notPng) : { blob: typed, name: meta.name };
	const url = URL.createObjectURL(file);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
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
	markLong(img, card, meta);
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
	card.addEventListener("att:from", (e) => {
		video.currentTime = e.detail;
		btn.click();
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
	card.addEventListener("att:from", (e) => {
		audio.currentTime = e.detail;
		if (audio.paused) btn.click();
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

const OPEN = `<svg class="att__go" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;

/** A page with a folded corner in the file family's color, its extension on it. */
export function fileIconEl(meta, cls = "att__icon") {
	const { family } = fileKind(meta.name, meta.type);
	const icon = el("span", cls, { "aria-hidden": "true", "data-family": family });
	icon.innerHTML = `<svg viewBox="0 0 40 48"><path class="att__icon-page" d="M6 0h20l14 14v28a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6z"/><path class="att__icon-fold" d="M26 0v8a6 6 0 0 0 6 6h8z"/></svg>`;
	const ext = el("span", "att__icon-ext");
	const label = extensionOf(meta.name, meta.type);
	ext.textContent = label.length > 5 ? label.slice(0, 4) : label;
	icon.append(ext);
	return icon;
}

/** "ZIP archive · 46.1 MB" */
export function fileInfo(meta) {
	return [fileKind(meta.name, meta.type).label, fmtSize(meta.size)].filter(Boolean).join(" · ");
}

// A file the app can't show inside itself (an archive, a document, an app):
// its family's icon, its name, what it is and how big, and a chevron to open.
function fileCard(meta) {
	const card = el("button", "att att--file", { type: "button", title: meta.name });
	const text = el("span", "att__text");
	const name = el("span", "att__name");
	name.textContent = baseName(meta.name);
	const info = el("span", "att__info");
	info.textContent = fileInfo(meta);
	text.append(name, info);
	card.append(fileIconEl(meta), text);
	card.insertAdjacentHTML("beforeend", OPEN);
	card.setAttribute("aria-label", `Open ${meta.name}, ${fileInfo(meta)}`);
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

/** Plays the recording or video `id` shown in `root` from `seconds`, and brings it into sight. */
export function playFrom(root, id, seconds) {
	const card = root.querySelector(`[data-att="${CSS.escape(id)}"]`);
	if (!card) return;
	card.dispatchEvent(new CustomEvent("att:from", { detail: seconds }));
	card.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

/** A stack (thread) or a wrapping row (reader, composer) of attachment cards. */
export function attachmentsEl(list, cls = "atts", options) {
	const box = el("div", cls);
	list.forEach((meta) => box.append(attachmentEl(meta, options)));
	return box;
}


export function sizeLabel(bytes) { return fmtSize(bytes); }

/** Release callbacks retained for an off-screen or removed card. */
export function releaseAttachments(root) {
 for (const node of root.querySelectorAll("[data-att]")) nearScreen?.unobserve(node);
 for (const [id, list] of waiters) {
  const keep = list.filter((w) => w.node.isConnected && !root.contains(w.node));
  if (keep.length) waiters.set(id, keep); else waiters.delete(id);
 }
}
