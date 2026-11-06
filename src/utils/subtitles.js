// Subtitle files read into cues ({ start, end, text }, times in seconds), so
// their cards and the file viewer can show them as subtitles rather than raw
// text. Reads SubRip (.srt), WebVTT (.vtt), Advanced SubStation (.ass/.ssa),
// YouTube's .sbv, lyrics (.lrc), MicroDVD (.sub) and TTML/DFXP (.ttml/.dfxp/.xml).

export const SUBTITLE_EXTS = new Set(["srt", "vtt", "ass", "ssa", "sbv", "lrc", "sub", "ttml", "dfxp"]);

const extOf = (name = "") => ((/\.([a-z0-9]+)$/i.exec(name) || [])[1] || "").toLowerCase();

/** True for a file whose name says it is subtitles. */
export const isSubtitleName = (name) => SUBTITLE_EXTS.has(extOf(name));

// "01:02:03,456", "1:02:03.45", "02:03.456", "0:00:01.00" → seconds.
function clock(s) {
	const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,3}))?$/.exec((s || "").trim());
	if (!m) return NaN;
	const frac = m[4] ? Number(`0.${m[4].padEnd(3, "0")}`) : 0;
	return (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

// Markup that only styles or places the text: <i>, <font>, <c.x>, {\an8},
// {\i1}, ASS "\N" line breaks.
function clean(text) {
	return text
		.replace(/\\N/gi, "\n")
		.replace(/\\h/g, " ")
		.replace(/\{\\[^}]*\}/g, "")
		.replace(/\{[a-z]:[^}]*\}/gi, "")
		.replace(/<\/?(?:[a-z][a-z0-9.]*|\d\d:[^>]*)(?:\s[^>]*)?>/gi, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&nbsp;/g, " ")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean)
		.join("\n");
}

function srtLike(text) {
	const cues = [];
	for (const block of text.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
		const lines = block.split("\n");
		const at = lines.findIndex((l) => /-->/.test(l));
		if (at < 0) continue;
		const [a, b] = lines[at].split("-->");
		const start = clock(a);
		const end = clock((b || "").trim().split(/\s+/)[0]);
		if (isNaN(start)) continue;
		const body = clean(lines.slice(at + 1).join("\n"));
		if (body) cues.push({ start, end: isNaN(end) ? start : end, text: body });
	}
	return cues;
}

function sbv(text) {
	const cues = [];
	for (const block of text.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
		const [times, ...rest] = block.split("\n");
		const m = /^([\d:.]+),([\d:.]+)$/.exec((times || "").trim());
		if (!m) continue;
		const body = clean(rest.join("\n"));
		if (body) cues.push({ start: clock(m[1]), end: clock(m[2]), text: body });
	}
	return cues;
}

function ass(text) {
	const cues = [];
	let format = null;
	for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
		if (/^Format:/i.test(line) && !format) {
			const cols = line.slice(7).split(",").map((c) => c.trim().toLowerCase());
			if (cols.includes("text") && cols.includes("start")) format = cols;
			continue;
		}
		if (!/^Dialogue:/i.test(line)) continue;
		const cols = format || ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
		const parts = line.slice(9).split(",");
		const textAt = cols.indexOf("text");
		const get = (k) => (parts[cols.indexOf(k)] || "").trim();
		const body = clean(parts.slice(textAt).join(","));
		if (body) cues.push({ start: clock(get("start")), end: clock(get("end")), text: body });
	}
	return format || cues.length ? cues : [];
}

function lrc(text) {
	const stamped = [];
	for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
		const times = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
		if (!times.length) continue;
		const body = clean(line.replace(/\[[^\]]*\]/g, "").replace(/<\d+:\d+(?:\.\d+)?>/g, ""));
		for (const t of times) stamped.push({ start: Number(t[1]) * 60 + Number(t[2].replace(":", ".")), text: body });
	}
	stamped.sort((a, b) => a.start - b.start);
	return stamped
		.map((c, i) => ({ ...c, end: stamped[i + 1] ? stamped[i + 1].start : c.start + 4 }))
		.filter((c) => c.text);
}

function microdvd(text) {
	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	let fps = 23.976;
	const cues = [];
	for (const line of lines) {
		const m = /^\{(\d+)\}\{(\d*)\}(.*)$/.exec(line.trim());
		if (!m) continue;
		// The first line may give the frame rate: {1}{1}25.000
		if (!cues.length && m[1] === "1" && m[2] === "1" && /^\d+(\.\d+)?$/.test(m[3].trim())) {
			fps = Number(m[3]);
			continue;
		}
		const body = clean(m[3].replace(/\|/g, "\n"));
		if (body) cues.push({ start: Number(m[1]) / fps, end: Number(m[2] || m[1]) / fps, text: body });
	}
	return cues;
}

function ttml(text) {
	const doc = new DOMParser().parseFromString(text, "application/xml");
	if (doc.querySelector("parsererror")) return [];
	const time = (v) => {
		if (!v) return NaN;
		const off = /^([\d.]+)(h|m|s|ms|t)$/.exec(v);
		if (off) return Number(off[1]) * { h: 3600, m: 60, s: 1, ms: 0.001, t: 1e-7 }[off[2]];
		return clock(v.replace(/:(\d+)$/, (m, f) => (v.split(":").length > 3 ? `.${f}` : m)));
	};
	const cues = [];
	for (const p of doc.getElementsByTagName("*")) {
		if (p.localName !== "p") continue;
		const start = time(p.getAttribute("begin"));
		if (isNaN(start)) continue;
		let end = time(p.getAttribute("end"));
		if (isNaN(end)) end = start + (time(p.getAttribute("dur")) || 0);
		for (const br of [...p.getElementsByTagName("*")].filter((n) => n.localName === "br")) br.replaceWith("\n");
		const body = clean(p.textContent || "");
		if (body) cues.push({ start, end, text: body });
	}
	return cues;
}

/**
 * The cues in a subtitle file's text, in time order; `name` picks the reader
 * (by extension), with a guess from the text when that finds nothing.
 */
export function parseSubtitles(text, name = "") {
	const ext = extOf(name);
	const readers = { srt: srtLike, vtt: srtLike, ass, ssa: ass, sbv, lrc, sub: microdvd, ttml, dfxp: ttml, xml: ttml };
	let cues = readers[ext] ? readers[ext](text) : [];
	if (!cues.length) {
		if (/-->/.test(text)) cues = srtLike(text);
		else if (/^\s*\[Script Info\]/im.test(text)) cues = ass(text);
		else if (/^\s*<\?xml|<tt[\s>]/i.test(text)) cues = ttml(text);
		else if (/^\[\d{1,3}:\d{2}/m.test(text)) cues = lrc(text);
	}
	return cues.filter((c) => isFinite(c.start)).sort((a, b) => a.start - b.start);
}

/** "1:02:03" or "2:03" for a time in seconds. */
export function timecode(seconds, { millis = false } = {}) {
	const s = Math.max(0, seconds || 0);
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = Math.floor(s % 60);
	const base = h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
	return millis ? `${base}.${String(Math.floor((s % 1) * 1000)).padStart(3, "0")}` : base;
}

/** How long the subtitles run, from the first line to the last. */
export const subtitlesLength = (cues) => (cues.length ? Math.max(...cues.map((c) => c.end || c.start)) : 0);

/** The cue playing at `t` seconds: the last that began by then (until the next one begins), or -1. */
export function cueAt(cues, t) {
	let lo = 0;
	let hi = cues.length - 1;
	let hit = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (cues[mid].start <= t + 0.05) {
			hit = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	// Well after the last line ends (the credits, the outro), none is marked.
	if (hit >= 0 && cues[hit + 1] == null && cues[hit].end > cues[hit].start && t > cues[hit].end + 5) return -1;
	return hit;
}

/**
 * Lines grouped into paragraphs, as lists of cue indexes: a new one starts
 * after a pause, at a new speaker (">>", "- ", "[Music]"), or once one is
 * long and a sentence ends (automatic captions have no full stops, so a very
 * long one is cut anyway).
 */
export function paragraphsOf(cues, { pause = 2, words = 55, most = 110 } = {}) {
	const out = [];
	let cur = [];
	let count = 0;
	cues.forEach((c, i) => {
		const prev = cues[i - 1];
		if (cur.length && prev) {
			const gap = c.start - Math.max(prev.start, prev.end || 0);
			const ended = /[.!?…]["'”’)\]]?$/.test(prev.text.trim());
			const speaker = /^(>>|[-–—]\s|\[|\()/.test(c.text.trim());
			if (gap >= pause || speaker || (count >= words && ended) || count >= most) {
				out.push(cur);
				cur = [];
				count = 0;
			}
		}
		cur.push(i);
		count += c.text.split(/\s+/).filter(Boolean).length;
	});
	if (cur.length) out.push(cur);
	return out;
}

/**
 * A subtitle file's bytes as text. Subtitles are often not UTF-8: UTF-16
 * (with its byte-order mark, as Windows tools save them), or an older
 * Windows encoding, read as Windows-1252 so accents aren't lost.
 */
export function decodeSubtitleBytes(buffer) {
	const b = new Uint8Array(buffer);
	if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
	if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
	// UTF-16 without its mark: every other byte of plain text is zero.
	const head = b.subarray(0, 200);
	const zeros = (from) => head.filter((x, i) => i % 2 === from && x === 0).length;
	if (head.length >= 8 && zeros(1) > head.length / 3) return new TextDecoder("utf-16le").decode(b);
	if (head.length >= 8 && zeros(0) > head.length / 3) return new TextDecoder("utf-16be").decode(b);
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^﻿/, "");
	} catch (_) {
		return new TextDecoder("windows-1252").decode(b);
	}
}

/** What the transcript's file picker takes: subtitle files, and plain text or XML that may hold them. */
export const SUBTITLE_ACCEPT = [...SUBTITLE_EXTS, "xml", "txt"].map((e) => `.${e}`).join(",");
