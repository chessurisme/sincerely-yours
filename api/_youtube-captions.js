// YouTube's caption tracks, read without a key: the list of a video's tracks
// from its player (api/transcript.js asks for it), and a track's timed text
// (XML) read into cues ({ start, end, text }, times in seconds). Kept apart
// from the route so tests can read the XML (tests/transcript.test.js).

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Text from timed-text XML: entities turned back into letters, tags dropped. */
export function xmlText(s) {
	return String(s || "")
		.replace(/<[^>]*>/g, "")
		.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
			if (e[0] === "#") {
				const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
				return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
			}
			return ENTITIES[e.toLowerCase()] ?? m;
		})
		.replace(/\s+/g, " ")
		.trim();
}

const attr = (tag, name) => {
	const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
	return m ? m[1] : null;
};

/**
 * The cues in a caption track's XML. Reads both of YouTube's shapes: the
 * plain one (<text start="1.2" dur="3.4">) and srv3 (<p t="1200" d="3400">,
 * times in milliseconds, words in <s>).
 */
export function parseTimedText(xml) {
	const cues = [];
	const text = String(xml || "");
	for (const m of text.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
		const start = Number(attr(m[1], "start"));
		const dur = Number(attr(m[1], "dur")) || 0;
		// The plain shape escapes its markup once more: &amp;#39; and &lt;i&gt;.
		const body = xmlText(xmlText(m[2])).replace(/<\/?[a-z][^>]*>/gi, "").trim();
		if (Number.isFinite(start) && body) cues.push({ start, end: start + dur, text: body });
	}
	if (!cues.length) {
		for (const m of text.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
			const t = Number(attr(m[1], "t"));
			const d = Number(attr(m[1], "d")) || 0;
			const body = xmlText(m[2]);
			if (Number.isFinite(t) && body) cues.push({ start: t / 1000, end: (t + d) / 1000, text: body });
		}
	}
	cues.sort((a, b) => a.start - b.start);
	// Auto captions overlap (each line stays up while the next one rolls in):
	// a line ends when the next begins, so only one is "now" at a time.
	for (let i = 0; i < cues.length - 1; i++) if (cues[i].end > cues[i + 1].start) cues[i].end = cues[i + 1].start;
	return cues;
}

/** A video's caption tracks from its player's answer: [{ lang, name, auto, url }]. */
export function captionTracks(player) {
	const list = (player && player.captions && player.captions.playerCaptionsTracklistRenderer && player.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
	return list
		.filter((t) => t && typeof t.baseUrl === "string" && /^https:\/\/www\.youtube\.com\/api\/timedtext\?/.test(t.baseUrl))
		.map((t) => ({
			lang: String(t.languageCode || ""),
			name: xmlText((t.name && (t.name.simpleText || (t.name.runs || []).map((r) => r.text).join(""))) || t.languageCode || ""),
			auto: t.kind === "asr",
			// The plain XML shape: srv3 is asked for by default and read too, but is bigger.
			url: t.baseUrl.replace(/&fmt=[^&]*/g, ""),
		}));
}

/**
 * The track to show: the one in `want` (a language code; `wantAuto` true or
 * false for the automatic or the written one) if there is one,
 * else the reader's own language, else English; written ones before
 * automatic ones, and the first track when nothing matches.
 */
export function pickTrack(tracks, want = "", own = "", wantAuto = null) {
	if (!tracks.length) return null;
	const base = (l) => String(l || "").toLowerCase().split("-")[0];
	const find = (lang, auto) => tracks.find((t) => (lang.includes("-") ? t.lang.toLowerCase() === lang.toLowerCase() : base(t.lang) === base(lang)) && (auto == null || t.auto === auto));
	if (want) {
		const exact = tracks.find((t) => t.lang === want && (wantAuto == null || t.auto === wantAuto)) || tracks.find((t) => t.lang === want);
		if (exact) return exact;
	}
	for (const lang of [want, own, "en"].filter(Boolean)) {
		const hit = find(lang, false) || find(lang, true);
		if (hit) return hit;
	}
	return tracks.find((t) => !t.auto) || tracks[0];
}
