// What the AI is given of an uploaded recording or video (no DOM, tested): which
// file on the card, where its sound is cut for Whisper, its words with their
// times, and which moments of a video are worth a picture. docs/wiki/ai.md.
import { isPrivate } from "./private-cards.js";
import { timecode } from "../utils/subtitles.js";

export const MAX_SECONDS = 30 * 60; // longer, and a phone runs out of memory opening its sound
export const MAX_SPOKEN = 40000; // characters of words with times; the same as api/summarize.js takes
export const FRAMES = 20;
export const FRAMES_A_SHEET = 4;
const WINDOW = 30; // seconds Whisper reads at once
const STEP = 0.1; // seconds of one loudness reading
const QUIET = 0.004; // loudness under which a stretch holds no talking

/** The recording or video a card's summary is made from: the first one kept on it, or null. Never a private card's, nor a link card's. */
export function mediaFile(n) {
	if (!n || n.article || n.canvas || isPrivate(n)) return null;
	return (Array.isArray(n.attachments) ? n.attachments : []).find((a) => a && (a.kind === "audio" || a.kind === "video")) || null;
}

/** The words already heard in that file, or null. */
export function heardWords(n, file = mediaFile(n)) {
	const t = n && n.transcript;
	return file && t && t.from === "device" && t.file === file.id && t.cues.length ? t.cues : null;
}

/**
 * Where to cut a sound (one channel of samples) for Whisper: [{ from, to }] in
 * seconds, each at most 30 long and ending at its quietest moment past 20, so a
 * word is rarely cut in two. Stretches with no sound are left out: Whisper makes words up for them.
 */
export function soundWindows(samples, rate) {
	const step = Math.round(rate * STEP);
	const loud = [];
	for (let i = 0; i < samples.length; i += step) {
		const end = Math.min(samples.length, i + step);
		let sum = 0;
		for (let k = i; k < end; k++) sum += samples[k] * samples[k];
		loud.push(Math.sqrt(sum / (end - i)));
	}
	const out = [];
	const most = WINDOW / STEP;
	for (let from = 0; from < loud.length; ) {
		let to = Math.min(loud.length, from + most);
		if (to < loud.length) for (let i = to - 1, low = Infinity; i >= from + 20 / STEP; i--) if (loud[i] < low) [low, to] = [loud[i], i + 1];
		if (loud.slice(from, to).some((v) => v > QUIET)) out.push({ from: from * STEP, to: Math.min(samples.length / rate, to * STEP) });
		from = to;
	}
	return out;
}

// What Whisper writes for a sound that isn't talking: "[Music]", "(applause)", "♪".
const NOT_SAID = /^(?:[\s♪♫.…*-]|\[[^\]]*\]|\([^)]*\))*$/;

/** Whisper's lines tidied: sounds that aren't talking left out, and a line it got stuck repeating kept once. */
export function tidyCues(cues) {
	const out = [];
	for (const c of cues) {
		const text = String(c.text || "").replace(/\s+/g, " ").trim();
		if (!text || NOT_SAID.test(text)) continue;
		const last = out[out.length - 1];
		if (last && last.text === text) last.end = Math.max(last.end, c.end);
		else out.push({ start: c.start, end: Math.max(c.start, c.end), text });
	}
	return out;
}

/** The words with a time every 15 seconds or so ("[2:15] Add the garlic…"), for the AI to point at. */
export function timedWords(cues) {
	const lines = [];
	let at = -Infinity;
	for (const c of cues) {
		if (c.start - at >= 15) {
			lines.push(`[${timecode(c.start)}] ${c.text}`);
			at = c.start;
		} else lines[lines.length - 1] += ` ${c.text}`;
	}
	return lines.join("\n").slice(0, MAX_SPOKEN);
}

/** Times (seconds) spread over a video, to look for its scene changes at: one a second, 60 at most. */
export function lookTimes(seconds) {
	const count = Math.max(1, Math.min(60, Math.floor(seconds)));
	return Array.from({ length: count }, (_, i) => ((i + 0.5) * seconds) / count);
}

/**
 * Which of the looked-at moments to keep, in order: the first, then the ones that
 * changed most from the moment before (`changes`, 0 to 255). One that hardly
 * changed is left out, so a still video gives a few pictures, not 20 the same.
 */
export function pickScenes(changes, most = FRAMES) {
	const moved = changes.map((change, i) => ({ change: i ? change : Infinity, i })).filter((x) => x.change > 4);
	return moved.sort((a, b) => b.change - a.change || a.i - b.i).slice(0, most).map((x) => x.i).sort((a, b) => a - b);
}
