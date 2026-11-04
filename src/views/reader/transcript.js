// The transcript under a video in the reader: what is said, line by line,
// with the line playing now marked and kept in sight. It sits under the
// video, not in a tab beside the notes, so the notes stay open while it's
// read. It reads line by line or as paragraphs, with or without times; its
// text can be selected and copied (never the times); its bar folds it away
// (all kept for the next video). The lines come from YouTube (through /api/transcript)
// or from a subtitle file the user loads (controllers/reader/transcript.js).
import { isVideo } from "../../models/note.js";
import { state } from "../../models/state.js";
import { cueAt, paragraphsOf, timecode } from "../../utils/subtitles.js";
import { $ } from "../dom.js";

const box = $("#reader-transcript");
const panel = $("#transcript-panel");
const list = $("#transcript-list");
const status = $("#transcript-status");
const tools = $("#transcript-tools");
const from = $("#transcript-from");
const toggle = $("#transcript-toggle");
const followBtn = $("#transcript-follow");

// What the open video's transcript is doing, by note id, for this session:
// "finding", "none" (no captions), "blocked", "busy", "unreachable".
export const transcriptStatus = new Map();
// The caption tracks YouTube has for a video, by note id, for the language menu.
export const transcriptTracks = new Map();

/** Whether a card gets a transcript: a YouTube video, or a video file the reader plays itself. */
export function hasTranscript(n) {
	if (!isVideo(n)) return false;
	const a = n.article;
	return !!a.videoId || !!(a.media && a.media.provider === "file");
}

/** Whether its transcript can be found on YouTube. */
export const canFindTranscript = (n) => !!(n && n.article && n.article.videoId);

// What is drawn now, so a redraw for another reason (a tag added) leaves the
// list, its scroll and the marked line alone.
let drawn = { id: null, cues: null, paragraphs: false };
let cues = [];
// Each cue's own element: its line, or its words inside a paragraph.
let cueEls = [];
let active = -1;
let follow = true;

/** A switch in the tools, pressed while it's on. */
function toggleBtn(action, label, icon, on, title) {
	const b = button(action, label, icon);
	b.classList.add("transcript__btn--switch");
	b.setAttribute("aria-pressed", String(on));
	b.title = title;
	return b;
}

function button(action, label, icon, primary = false) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `transcript__btn${primary ? " transcript__btn--primary" : ""}`;
	b.dataset.transcript = action;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${icon}" /></svg><span></span>`;
	b.lastElementChild.textContent = label;
	return b;
}

function languageMenu(n) {
	const tracks = transcriptTracks.get(n.id) || [];
	if (tracks.length < 2 || !n.transcript || n.transcript.from !== "YouTube") return null;
	const sel = document.createElement("select");
	sel.className = "transcript__lang";
	sel.dataset.transcript = "lang";
	sel.setAttribute("aria-label", "Language");
	for (const t of tracks) {
		const o = document.createElement("option");
		o.value = `${t.lang}|${t.auto ? "auto" : ""}`;
		o.textContent = t.auto ? `${t.name} (auto)` : t.name;
		o.selected = t.lang === n.transcript.lang && !!t.auto === !!n.transcript.auto;
		sel.append(o);
	}
	return sel;
}

function fromLabel(t) {
	if (!t) return "";
	if (t.from === "file") return t.name || "From a file";
	const lang = t.name ? ` · ${t.name}` : "";
	return `YouTube${lang}${t.auto ? " (auto)" : ""}`;
}

function statusParts(n) {
	const s = transcriptStatus.get(n.id);
	const say = (text) => Object.assign(document.createElement("p"), { className: "transcript__say", textContent: text });
	const row = (...btns) => {
		const r = document.createElement("div");
		r.className = "transcript__btns";
		r.append(...btns.filter(Boolean));
		return r;
	};
	const find = canFindTranscript(n);
	const load = button("load", "Load SRT", "paperclip", !find);
	if (s === "finding") {
		const lines = document.createElement("div");
		lines.className = "transcript__finding";
		lines.setAttribute("aria-hidden", "true");
		for (let i = 0; i < 4; i++) lines.append(document.createElement("span"));
		return [say("Looking for the transcript…"), lines];
	}
	const again = find && button("find", "Try again", "refresh", true);
	if (s === "none") return [say("This video has no captions on YouTube. You can load a subtitle file (.srt) instead."), row(load)];
	if (s === "blocked") return [say("YouTube didn't let the app read the captions just now. Try again later, or load a subtitle file (.srt)."), row(again, load)];
	if (s === "busy") return [say("That's a lot of tries for today. Try again tomorrow, or load a subtitle file (.srt)."), row(load)];
	if (s === "unreachable") return [say("The transcript couldn't be reached. Check that you're online, then try again."), row(again, load)];
	if (!find) return [say("Load a subtitle file (.srt, .vtt) to read along under the video."), row(load)];
	return [say("Play the video to find its transcript, or load a subtitle file (.srt)."), row(button("find", "Find transcript", "search", true), load)];
}

// A time that plays from there. Its digits are drawn by the stylesheet (from
// data-time), not written in the page, so a selection never copies them.
function timeEl(start) {
	const time = document.createElement("button");
	time.type = "button";
	time.className = "transcript__time";
	time.dataset.t = String(start);
	time.dataset.time = timecode(start);
	time.setAttribute("aria-label", `Play from ${timecode(start)}`);
	return time;
}

function lineEl(c, i) {
	const li = document.createElement("li");
	li.className = "transcript__line";
	li.dataset.i = String(i);
	const text = document.createElement("span");
	text.className = "transcript__text";
	text.textContent = c.text;
	li.append(timeEl(c.start), text);
	cueEls.push(li);
	return li;
}

// A paragraph: its first time, then its lines run together as one text.
function paragraphEl(group) {
	const li = document.createElement("li");
	li.className = "transcript__line transcript__line--para";
	const text = document.createElement("p");
	text.className = "transcript__text";
	group.forEach((i, k) => {
		const span = document.createElement("span");
		span.className = "transcript__cue";
		span.dataset.i = String(i);
		span.textContent = cues[i].text.replace(/\s*\n+\s*/g, " ");
		if (k) text.append(" ");
		text.append(span);
		cueEls[i] = span;
	});
	li.append(timeEl(cues[group[0]].start), text);
	return li;
}

/** Draws the transcript box for card `n` (or hides it). */
export function fillTranscript(n) {
	const show = !!n && hasTranscript(n);
	box.hidden = !show;
	if (!show) {
		drawn = { id: null, cues: null, paragraphs: false };
		cues = [];
		cueEls = [];
		active = -1;
		return list.replaceChildren();
	}
	const t = n.transcript || null;
	const hidden = state.transcriptHidden;
	box.classList.toggle("transcript--folded", hidden);
	toggle.setAttribute("aria-expanded", String(!hidden));
	toggle.setAttribute("aria-label", hidden ? "Show transcript" : "Hide transcript");
	toggle.title = hidden ? "Show transcript" : "Hide transcript";
	panel.hidden = hidden;
	const paragraphs = state.transcriptParagraphs;
	box.classList.toggle("transcript--paragraphs", paragraphs);
	box.classList.toggle("transcript--no-times", !state.transcriptTimes);
	from.textContent = fromLabel(t);
	const finding = transcriptStatus.get(n.id) === "finding";
	// The tools, once there are lines: Paragraphs, Times, the language, Copy, Find again, Load SRT.
	tools.replaceChildren();
	if (t && !hidden) {
		tools.append(
			toggleBtn("paragraphs", "Paragraphs", "wrap-text", paragraphs, paragraphs ? "Show one line at a time" : "Join the lines into paragraphs"),
			toggleBtn("times", "Times", "list-ordered", state.transcriptTimes, state.transcriptTimes ? "Hide the times" : "Show the times"),
		);
		const lang = languageMenu(n);
		if (lang) tools.append(lang);
		const copy = button("copy", "Copy", "copy");
		copy.title = "Copy the whole transcript, without the times";
		tools.append(copy);
		if (canFindTranscript(n)) {
			const again = button("find", "Find again", "refresh");
			again.disabled = finding;
			again.title = "Look for the transcript on YouTube again";
			tools.append(again);
		}
		const load = button("load", "Load SRT", "paperclip");
		load.title = "Use a subtitle file instead (.srt, .vtt, .ass, .sbv, .lrc)";
		tools.append(load);
	}
	tools.hidden = !tools.children.length;
	// While looking again, the lines found before stay readable under a word that says so.
	if (!t) status.replaceChildren(...statusParts(n));
	else if (finding) status.replaceChildren(Object.assign(document.createElement("p"), { className: "transcript__say", textContent: "Looking for the transcript again…" }));
	else status.replaceChildren();
	status.hidden = !status.children.length;
	list.hidden = !t;
	if (!t) {
		drawn = { id: n.id, cues: null, paragraphs };
		cues = [];
		cueEls = [];
		active = -1;
		list.replaceChildren();
		return;
	}
	if (drawn.id === n.id && drawn.cues === t.cues && drawn.paragraphs === paragraphs) return;
	const relaid = drawn.id === n.id && drawn.cues === t.cues;
	drawn = { id: n.id, cues: t.cues, paragraphs };
	cues = t.cues;
	cueEls = [];
	const was = active;
	active = -1;
	list.replaceChildren(...(paragraphs ? paragraphsOf(cues).map(paragraphEl) : cues.map(lineEl)));
	// Only the layout changed: the line playing stays marked and in sight.
	if (relaid && was >= 0) return markAt(was, false);
	// New lines (another card, another language, a file loaded): from the top, following the video.
	list.scrollTop = 0;
	setFollow(true);
}

/** Whether the lines read as paragraphs now. */
export const inParagraphs = () => drawn.paragraphs;

/** Folds the transcript to its bar, or opens it. */
export function setTranscriptFolded(n, folded) {
	state.transcriptHidden = folded;
	fillTranscript(n);
	if (!folded && active >= 0) keepInSight(active, false);
}

/** Whether the list keeps the line playing now in sight; off while the user scrolls it themselves. */
export function setFollow(on) {
	follow = on;
	followBtn.hidden = on || !cues.length || active < 0;
	if (on && active >= 0) keepInSight(active, true);
}

export const isFollowing = () => follow;

function keepInSight(i, smooth) {
	const li = cueEls[i];
	if (!li || panel.hidden) return;
	// The line sits a third of the way down, so what was just said stays above it.
	const top = li.offsetTop - list.clientHeight / 3;
	const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
	list.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduce ? "smooth" : "auto" });
}

/** Marks the line playing at `t` seconds (the video's time), and keeps it in sight. */
export function markTranscriptTime(t) {
	if (!cues.length || box.hidden) return;
	const i = cueAt(cues, t);
	if (i !== active) markAt(i, true);
}

function markAt(i, smooth) {
	const prev = cueEls[active];
	if (prev) {
		prev.classList.remove("transcript__now");
		prev.removeAttribute("aria-current");
	}
	active = i;
	const el = cueEls[i];
	if (!el) {
		followBtn.hidden = true;
		return;
	}
	el.classList.add("transcript__now");
	el.setAttribute("aria-current", "true");
	if (follow) keepInSight(i, smooth);
	else followBtn.hidden = false;
}

/** The transcript as plain text, without times: one line of speech per line, or its paragraphs with a blank line between. */
export function transcriptText(t, paragraphs = false) {
	if (!t || !Array.isArray(t.cues)) return "";
	const one = (c) => c.text.replace(/\s*\n+\s*/g, " ");
	if (!paragraphs) return t.cues.map(one).join("\n");
	return paragraphsOf(t.cues)
		.map((g) => g.map((i) => one(t.cues[i])).join(" "))
		.join("\n\n");
}
