// The transcript under the reader's video (views/reader/transcript.js): the
// video's time, followed so the line said now is marked; its transcript
// found on YouTube the first time the video plays (once a session, kept in
// the note), again on Find again, or read from a subtitle file: picked
// (Load subtitles), dropped on it, or already attached to the note.
// Opening a card still doesn't reach YouTube: only playing it, or a press.
import { report } from "../../models/problems.js";
import * as attFiles from "../../services/attachments.js";
import { db } from "../../models/db.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { fetchTranscript } from "../../services/transcript.js";
import { decodeSubtitleBytes, isSubtitleName, parseSubtitles, SUBTITLE_ACCEPT } from "../../utils/subtitles.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { seekReaderVideo } from "../../views/reader/article.js";
import { readerAtts, readerVideo } from "../../views/reader/elements.js";
import { canFindTranscript, fillTranscript, hasTranscript, inParagraphs, isFollowing, itemText, markTranscriptTime, setFollow, setTranscriptFolded, transcriptStatus, transcriptText, transcriptTracks } from "../../views/reader/transcript.js";
import { change } from "./extras.js";
import { learnLength } from "./video-length.js";

const YT_ORIGIN = "https://www.youtube-nocookie.com";
const MAX_FILE = 5 * 1024 * 1024;

// The video's clock: its time when last told, and whether it's running since.
const clock = { t: 0, at: 0, playing: false, rate: 1 };
let frame = null; // the YouTube player, while one is up
let video = null; // a video file's own player
let ticker = 0;
let hello = 0;

const now = () => (clock.playing ? clock.t + ((performance.now() - clock.at) / 1000) * clock.rate : clock.t);
function setClock(t, playing = clock.playing) {
	clock.t = Math.max(0, t);
	clock.at = performance.now();
	clock.playing = playing;
}

const stillOpen = (id) => {
	const cur = currentReaderNote();
	return cur && cur.id === id ? cur : null;
};

/** Looks the open video's transcript up on YouTube; `force` looks again even when it has one. */
async function findTranscript(n, { force = false, lang = "", auto = null } = {}) {
	if (!n || !canFindTranscript(n)) return;
	if (!force && (n.transcript || transcriptStatus.has(n.id))) return;
	if (transcriptStatus.get(n.id) === "finding") return;
	if (state.offline) {
		if (n.transcript) return toast("Go online to look for the transcript");
		transcriptStatus.set(n.id, "unreachable");
		return fillTranscript(n);
	}
	transcriptStatus.set(n.id, "finding");
	fillTranscript(n);
	let found;
	try {
		found = await fetchTranscript(n.article.videoId, lang, auto);
	} catch (e) {
		const reason = (e && e.reason) || "unreachable";
		const cur = stillOpen(n.id);
		// Closed (or another card opened) while looking: try again next time it plays.
		if (!cur) return transcriptStatus.delete(n.id);
		transcriptStatus.set(n.id, reason);
		// With what each way of asking YouTube said, to see why. A video with no captions is no problem.
		if (reason !== "none") report("The transcript could not be fetched from YouTube", Object.assign(new Error(reason, { cause: e }), { reason: e?.detail || "" }), { level: "warn", part: "Transcript" });
		// Lines kept from before stay; a toast says this try didn't work.
		if (cur.transcript) {
			toast(reason === "none" ? "No captions on YouTube for this one" : reason === "busy" ? "Too many tries today" : "Couldn't get the transcript just now");
		}
		return fillTranscript(cur);
	}
	transcriptStatus.delete(n.id);
	if (Array.isArray(found.tracks)) transcriptTracks.set(n.id, found.tracks);
	if (!stillOpen(n.id)) return;
	await change((x) => ({ ...x, transcript: { cues: found.cues, from: "YouTube", lang: found.lang, name: found.name, auto: !!found.auto, at: new Date().toISOString() } }));
	if (force) toast(synced("Transcript updated"));
}

/**
 * What a saved transcript says: it's kept in the note, so with Google Drive
 * backup on (controllers/sync.js uploads the change right away) the other
 * devices get it on their next sync.
 */
const synced = (words) => (state.googleLinked ? `${words}. Saving to Drive for your other devices` : words);

/** A subtitle file's lines, whatever its format and text encoding; [] when it has none. */
async function readSubtitles(blob, name) {
	const text = decodeSubtitleBytes(await blob.arrayBuffer());
	return parseSubtitles(text, isSubtitleName(name) ? name : "");
}

/** A subtitle file the user picked or dropped, read into the open video's transcript. */
async function loadFile(file) {
	const n = currentReaderNote();
	if (!file || !n || !hasTranscript(n)) return;
	if (file.size > MAX_FILE) return toast("That file is too big for subtitles");
	let cues = [];
	try {
		cues = await readSubtitles(file, file.name);
	} catch (e) {
		report("A transcript file could not be read", e, { level: "warn", part: "Transcript" });
		return toast("Couldn't read that file");
	}
	if (!cues.length) return toast("No timed lines in that file. Try .srt, .vtt, .ass, .sbv, .lrc, .sub or .ttml");
	transcriptStatus.delete(n.id);
	await change((x) => ({ ...x, transcript: { cues, from: "file", name: file.name, at: new Date().toISOString() } }));
	toast(synced("Transcript loaded"));
}

/**
 * When a video card opens without a transcript but with a subtitle file
 * attached to the note, that file becomes its transcript (on the device;
 * nothing is fetched).
 */
export async function transcriptFor(n) {
	if (!n || n.transcript || !hasTranscript(n)) return;
	const file = (n.attachments || []).find((a) => isSubtitleName(a.name));
	if (!file) return;
	let cues = [];
	try {
		const blob = await attFiles.blobFor(file.id);
		if (blob && blob.size <= MAX_FILE) cues = await readSubtitles(blob, file.name);
	} catch (e) {
		report("A transcript file on a card could not be read", e, { level: "warn", part: "Transcript" });
		return;
	}
	const cur = stillOpen(n.id);
	if (!cues.length || !cur || cur.transcript) return;
	await change((x) => ({ ...x, transcript: { cues, from: "file", name: file.name, at: new Date().toISOString() } }));
}

// ---- The video's time ----------------------------------------------------------

function tick() {
	if (frame || video) markTranscriptTime(video ? video.currentTime : now());
}

// The YouTube player says nothing until told someone is listening; it may not
// be ready on its first load event, so it's told a few times.
function greet() {
	clearInterval(hello);
	let tries = 0;
	const say = () => {
		if (!frame || !frame.contentWindow || tries++ > 20) return clearInterval(hello);
		frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "reader", channel: "widget" }), YT_ORIGIN);
		frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"], id: "reader", channel: "widget" }), YT_ORIGIN);
	};
	say();
	hello = setInterval(say, 500);
}

function onPlayerMessage(e) {
	if (e.origin !== YT_ORIGIN || !frame || e.source !== frame.contentWindow) return;
	let d = e.data;
	if (typeof d === "string") {
		try {
			d = JSON.parse(d);
		} catch (_) {
			return;
		}
	}
	if (!d || typeof d !== "object") return;
	// It hears us: no need to say it again.
	clearInterval(hello);
	if (d.event === "onStateChange" && typeof d.info === "number") setClock(now(), d.info === 1);
	const info = d.event === "infoDelivery" || d.event === "initialDelivery" ? d.info : null;
	if (!info || typeof info !== "object") return;
	const playing = typeof info.playerState === "number" ? info.playerState === 1 : clock.playing;
	// A live stream's length keeps growing.
	if (info.duration > 0 && !info.videoData?.isLive) learnLength(info.duration);
	if (typeof info.playbackRate === "number" && info.playbackRate > 0) clock.rate = info.playbackRate;
	if (typeof info.currentTime === "number") setClock(info.currentTime, playing);
	else if (playing !== clock.playing) setClock(now(), playing);
	tick();
}

/** The reader's video changed (played, or another card opened): follow the new player. */
function watchPlayer() {
	const el = readerVideo.querySelector("iframe, video");
	const nextFrame = el && el.tagName === "IFRAME" ? el : null;
	const nextVideo = el && el.tagName === "VIDEO" ? el : null;
	if (nextFrame === frame && nextVideo === video) return;
	frame = nextFrame;
	video = nextVideo;
	clearInterval(hello);
	clearInterval(ticker);
	ticker = 0;
	setClock(0, false);
	if (frame) {
		// The player's link says where it starts (a time pressed before it played).
		const start = Number(new URL(frame.src).searchParams.get("start")) || 0;
		setClock(start, false);
		frame.addEventListener("load", greet);
		greet();
	}
	if (video) ["timeupdate", "seeked", "play"].forEach((t) => video.addEventListener(t, tick));
	if (frame || video) ticker = setInterval(tick, 250);
	// The video plays for the first time: its transcript is looked for now.
	const n = currentReaderNote();
	if (frame && n && hasTranscript(n)) findTranscript(n);
}

export function initReaderTranscript() {
	new MutationObserver(watchPlayer).observe(readerVideo, { childList: true });
	window.addEventListener("message", onPlayerMessage);
	// A video file, linked or kept, knows its length once it starts to load (the event doesn't bubble).
	// A file attached to a link card isn't the card's own video.
	readerVideo.addEventListener("loadedmetadata", (e) => learnLength(e.target.duration), true);
	readerAtts.addEventListener("loadedmetadata", (e) => e.target.tagName === "VIDEO" && !currentReaderNote()?.article && learnLength(e.target.duration), true);

	const box = $("#reader-transcript");
	const list = $("#transcript-list");
	const fileInput = $("#transcript-file");
	fileInput.accept = SUBTITLE_ACCEPT;

	// On a touch screen there's no hovering: ⋯ brings the bar up, and puts it away.
	const more = $("#transcript-more");
	const showBar = (on) => {
		box.classList.toggle("transcript--bar", on);
		more.setAttribute("aria-expanded", String(on));
	};
	more.addEventListener("click", () => showBar(!box.classList.contains("transcript--bar")));
	document.addEventListener("pointerdown", (e) => {
		if (box.classList.contains("transcript--bar") && !box.contains(e.target)) showBar(false);
	});

	// A subtitle file dropped on it is loaded, like one picked.
	box.addEventListener("dragover", (e) => {
		if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
		e.preventDefault();
		box.classList.add("transcript--drop");
	});
	box.addEventListener("dragleave", (e) => {
		if (!box.contains(e.relatedTarget)) box.classList.remove("transcript--drop");
	});
	box.addEventListener("drop", (e) => {
		const file = e.dataTransfer?.files?.[0];
		box.classList.remove("transcript--drop");
		if (!file) return;
		e.preventDefault();
		e.stopPropagation();
		loadFile(file);
	});

	$("#transcript-toggle").addEventListener("click", () => {
		const n = currentReaderNote();
		if (!n) return;
		const folded = !state.transcriptHidden;
		setTranscriptFolded(n, folded);
		db.setSetting("transcriptHidden", folded);
	});

	box.addEventListener("click", async (e) => {
		const n = currentReaderNote();
		if (!n) return;
		const time = e.target.closest(".transcript__time");
		if (time) {
			const t = Number(time.dataset.t) || 0;
			if (seekReaderVideo(t)) {
				setClock(t);
				setFollow(true);
				tick();
			}
			return;
		}
		if (e.target.closest("#transcript-follow")) return setFollow(true);
		const copyOne = e.target.closest(".transcript__copy");
		if (copyOne) {
			try {
				await navigator.clipboard.writeText(itemText(copyOne.closest("li")));
				copyOne.classList.add("transcript__copy--done");
				setTimeout(() => copyOne.classList.remove("transcript__copy--done"), 1200);
				toast("Copied");
			} catch (e) {
				report("The transcript could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
			return;
		}
		const btn = e.target.closest("button[data-transcript]");
		if (!btn) return;
		const what = btn.dataset.transcript;
		if (what === "paragraphs" || what === "times") {
			const key = what === "paragraphs" ? "transcriptParagraphs" : "transcriptTimes";
			state[key] = !state[key];
			db.setSetting(key, state[key]);
			fillTranscript(n);
		} else if (what === "load") fileInput.click();
		else if (what === "find") {
			const t = n.transcript;
			findTranscript(n, { force: true, lang: t && t.from === "YouTube" ? t.lang || "" : "", auto: t && t.from === "YouTube" ? !!t.auto : null });
		} else if (what === "copy") {
			try {
				await navigator.clipboard.writeText(transcriptText(n.transcript, inParagraphs()));
				toast("Transcript copied");
			} catch (e) {
				report("The transcript could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		}
	});

	box.addEventListener("change", (e) => {
		const sel = e.target.closest('select[data-transcript="lang"]');
		const n = currentReaderNote();
		if (!sel || !n) return;
		const [lang, auto] = sel.value.split("|");
		findTranscript(n, { force: true, lang, auto: auto === "auto" });
	});

	fileInput.addEventListener("change", () => {
		const file = fileInput.files && fileInput.files[0];
		fileInput.value = "";
		loadFile(file);
	});

	// What's selected is copied as words alone: no times, one line of speech
	// per line (or a blank line between paragraphs), whatever the browser
	// would have made of the list's layout.
	list.addEventListener("copy", (e) => {
		const sel = getSelection();
		if (!sel || !sel.rangeCount || sel.isCollapsed || !e.clipboardData) return;
		const frag = sel.getRangeAt(0).cloneContents();
		frag.querySelectorAll(".transcript__time, .transcript__copy").forEach((x) => x.remove());
		const tidy = (s) => s.replace(/\s+/g, " ").trim();
		const items = [...frag.querySelectorAll("li")];
		const text = items.length ? items.map((li) => tidy(li.textContent)).filter(Boolean).join(inParagraphs() ? "\n\n" : "\n") : tidy(frag.textContent);
		if (!text) return;
		e.clipboardData.setData("text/plain", text);
		e.preventDefault();
	});

	// Scrolling or selecting in the list stops it following the video until
	// "Back to now" is pressed (or a time is).
	const stopFollowing = (e) => {
		if (e.target.closest && e.target.closest(".transcript__time, .transcript__copy")) return;
		if (isFollowing()) setFollow(false);
	};
	list.addEventListener("wheel", stopFollowing, { passive: true });
	list.addEventListener("touchstart", stopFollowing, { passive: true });
	list.addEventListener("pointerdown", stopFollowing);
	list.addEventListener("keydown", (e) => {
		if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) stopFollowing(e);
	});
}
