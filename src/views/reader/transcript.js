// The transcript under a video in the reader: what is said, as paragraphs
// (or line by line), with the words said now marked and kept in sight. It
// sits under the video, not in a tab beside the notes, so the notes stay
// open while it's read. Only the words show: its bar of tools under them
// (paragraphs, times, copy, find again, load subtitles, fold; each named in
// its tooltip) comes up when the pointer is over it, or with its ⋯ button on
// a touch screen. Back to now sits in that bar, and shows by itself. Each line or
// paragraph has its own copy button; a copy never takes the times. The
// lines come from YouTube (through /api/transcript) or a subtitle file
// (controllers/reader/transcript.js).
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
// "finding", "none" (no captions), "blocked", "busy", "forbidden", "unreachable".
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
// list, its scroll and the marked words alone.
let drawn = { id: null, cues: null, paragraphs: false };
let cues = [];
// Each cue's own element: its line, or its words inside a paragraph.
let cueEls = [];
let active = -1;
let follow = true;

const icon = (name, size = 16) => `<svg class="icon icon--${size}" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/** A small round button in the bar, its name in its tooltip. */
function iconBtn(action, label, name, pressed = null) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "transcript__icon";
	b.dataset.transcript = action;
	b.innerHTML = icon(name);
	b.setAttribute("aria-label", label);
	b.title = label;
	if (pressed != null) b.setAttribute("aria-pressed", String(pressed));
	return b;
}

/** A quiet word to press, for the empty and error states. */
function wordBtn(action, label) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "transcript__word";
	b.dataset.transcript = action;
	b.textContent = label;
	return b;
}

function languageMenu(n) {
	const tracks = transcriptTracks.get(n.id) || [];
	if (tracks.length < 2 || !n.transcript || n.transcript.from !== "YouTube") return null;
	const sel = document.createElement("select");
	sel.className = "transcript__lang";
	sel.dataset.transcript = "lang";
	sel.setAttribute("aria-label", "Language");
	sel.title = "Language";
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

/** The words shown while there are no lines: looking, or why not, and what to do. */
function statusParts(n) {
	const s = transcriptStatus.get(n.id);
	if (s === "finding") {
		const lines = document.createElement("div");
		lines.className = "transcript__finding";
		lines.setAttribute("aria-label", "Looking for the transcript");
		lines.setAttribute("role", "status");
		for (let i = 0; i < 3; i++) lines.append(document.createElement("span"));
		return [lines];
	}
	const find = canFindTranscript(n);
	const words =
		{
			none: "No captions on YouTube for this video.",
			blocked: "YouTube wouldn't share the captions just now.",
			busy: "That's a lot of tries for today.",
			forbidden: "This copy of the app can't ask for transcripts.",
			unreachable: "The transcript couldn't be reached.",
		}[s] || (find ? "No transcript yet." : "Add subtitles to read along.");
	const p = document.createElement("p");
	p.className = "transcript__say";
	p.append(words, " ");
	const again = !s ? "Find it" : s !== "none" && s !== "busy" ? "Try again" : "";
	if (find && again) p.append(wordBtn("find", again), " · ");
	p.append(wordBtn("load", "Load subtitles"));
	return [p];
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
	time.title = `Play from ${timecode(start)}`;
	return time;
}

function copyEl(label) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "transcript__copy";
	b.innerHTML = icon("copy", 12);
	b.setAttribute("aria-label", label);
	b.title = label;
	return b;
}

function lineEl(c, i) {
	const li = document.createElement("li");
	li.className = "transcript__line";
	li.dataset.i = String(i);
	const text = document.createElement("span");
	text.className = "transcript__text";
	text.textContent = c.text;
	li.append(timeEl(c.start), text, copyEl("Copy this line"));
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
	li.append(timeEl(cues[group[0]].start), text, copyEl("Copy this paragraph"));
	return li;
}

function fillTools(n, t) {
	tools.replaceChildren();
	if (!t) return;
	const paragraphs = state.transcriptParagraphs;
	tools.append(
		iconBtn("paragraphs", paragraphs ? "Show line by line" : "Show as paragraphs", "wrap-text", paragraphs),
		iconBtn("times", state.transcriptTimes ? "Hide times" : "Show times", "list-ordered", state.transcriptTimes),
		iconBtn("copy", "Copy all (without times)", "copy"),
	);
	const lang = languageMenu(n);
	if (lang) tools.append(lang);
	if (canFindTranscript(n)) {
		const again = iconBtn("find", "Find on YouTube again", "refresh");
		again.disabled = transcriptStatus.get(n.id) === "finding";
		tools.append(again);
	}
	tools.append(iconBtn("load", "Load subtitles (.srt, .vtt, .ass, .sbv…)", "paperclip"));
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
	const folded = state.transcriptHidden;
	const finding = transcriptStatus.get(n.id) === "finding";
	box.classList.toggle("transcript--folded", folded);
	box.classList.toggle("transcript--empty", !t);
	box.classList.toggle("transcript--finding", finding);
	box.classList.toggle("transcript--no-times", !state.transcriptTimes);
	toggle.setAttribute("aria-expanded", String(!folded));
	toggle.setAttribute("aria-label", folded ? "Show transcript" : "Hide transcript");
	toggle.title = folded ? "Show transcript" : "Hide transcript";
	panel.hidden = folded;
	from.textContent = fromLabel(t);
	fillTools(n, t);
	status.replaceChildren(...(t ? [] : statusParts(n)));
	status.hidden = !status.children.length;
	const paragraphs = state.transcriptParagraphs;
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
	// Only the layout changed: the words playing stay marked and in sight.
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

/** Whether the list keeps the words playing now in sight; off while the user scrolls it themselves. */
export function setFollow(on) {
	follow = on;
	followBtn.hidden = on || !cues.length || active < 0;
	if (on && active >= 0) keepInSight(active, true);
}

export const isFollowing = () => follow;

function keepInSight(i, smooth) {
	const el = cueEls[i];
	if (!el || panel.hidden) return;
	// The words sit a third of the way down, so what was just said stays above them.
	const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - list.clientHeight / 3;
	const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
	list.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduce ? "smooth" : "auto" });
}

/** Marks the words playing at `t` seconds (the video's time), and keeps them in sight. */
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

/** The words of one line or paragraph of the list (its copy button's), without its time. */
export function itemText(li) {
	const text = li && li.querySelector(".transcript__text");
	return text ? text.textContent.replace(/\s+/g, " ").trim() : "";
}
