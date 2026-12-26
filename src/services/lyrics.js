// Lyrics, for free, from LRCLIB (https://lrclib.net): an open database of
// lyrics with a public API that needs no key and lets a browser ask it
// directly. A song card's title and artist are often untidy ("Daughter -
// Medicine (Sound Remedy Remix)" by "SOUND REMEDY", "… (Official Video)"),
// so a few readings of them are tried in turn, the closest first.
//
// Most songs there also have their lyrics timed ("[01:02.35] a line"), so
// the Lyrics tab can follow the song as it plays, line by line.

import { report } from "../models/problems.js";

const API = "https://lrclib.net/api/search";

/** A title without what video sites add to it: "(Official Video)", "[Lyrics]", "| NCS Release", "ft. Someone". */
export function tidyTitle(title) {
	return (title || "")
		.replace(/\s*[[(【][^\])】]*\b(official|lyrics?|audio|video|visuali[sz]er|mv|hd|4k|release|music video)\b[^\])】]*[\])】]/gi, "")
		.replace(/\s*\|.*$/, "")
		.replace(/\s+(?:ft|feat)\.?\s+.*$/i, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** "Artist - Song" in a title, as { artist, track }, or null. */
function splitTitle(t) {
	const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(t);
	return m ? { artist: m[1].trim(), track: m[2].trim() } : null;
}

/**
 * The ways to ask for a song, closest first: { track, artist }, { track, album }
 * or { q }. An album song with no artist known is asked for with its album's
 * name, so a common title ("First Love") finds the right song.
 */
export function lyricsQueries(title, artist, album = "") {
	const t = tidyTitle(title);
	const a = (artist || "").replace(/\s*-\s*Topic$/i, "").trim();
	const out = [];
	// "Artist - Song" in the title (a remix uploaded by its remixer, a YouTube
	// upload): that artist first, since the uploader is often not the singer.
	const m = splitTitle(t);
	if (m) out.push({ track: m.track, artist: m.artist }, { track: m.track.replace(/\s*[([][^\])]*[\])]/g, "").trim(), artist: m.artist });
	if (t && a) out.push({ track: t, artist: a });
	const bare = t.replace(/\s*[([][^\])]*[\])]/g, "").trim();
	if (bare && bare !== t && a) out.push({ track: bare, artist: a });
	const al = (album || "").trim();
	if (t && al && !a) out.push({ track: bare || t, album: al }, { q: `${al} ${bare || t}` });
	if (t) out.push({ q: [a, t].filter(Boolean).join(" ") });
	const seen = new Set();
	return out.filter((x) => {
		const key = JSON.stringify(x).toLowerCase();
		if (seen.has(key) || !(x.q || x.track)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * The lyrics of a song: { text, synced, instrumental, from: "LRCLIB", url } when
 * LRCLIB has them, or null when it has none. Throws when LRCLIB can't be
 * reached (offline, down), so the caller can say "try again". `synced` is
 * the timed lyrics (LRC), or "" when LRCLIB only has them untimed.
 */
export async function findLyrics(title, artist, album = "") {
	let reached = false;
	// The first untimed (or instrumental) match, kept in case no reading finds them timed.
	let untimed = null;
	for (const query of lyricsQueries(title, artist, album)) {
		const params = query.q ? { q: query.q } : query.album ? { track_name: query.track, album_name: query.album } : { track_name: query.track, artist_name: query.artist };
		let list;
		try {
			const res = await fetch(`${API}?${new URLSearchParams(params)}`, { headers: { Accept: "application/json" } });
			if (!res.ok) continue;
			list = await res.json();
			reached = true;
		} catch (e) {
			report("The lyrics site could not be reached", e, { level: "warn", part: "Lyrics" });
			continue;
		}
		if (!Array.isArray(list)) continue;
		const worded = (r) => r && typeof r.plainLyrics === "string" && r.plainLyrics.trim();
		// Timed ones from among the closest matches (the first few): found, they're the answer.
		const timed = list.slice(0, 5).find((r) => worded(r) && isTimed(r.syncedLyrics));
		if (timed) return answer(timed);
		// Untimed only: the next reading may find them timed.
		untimed = untimed || list.find(worded) || list.find((r) => r && r.instrumental === true) || null;
	}
	if (untimed) return answer(untimed);
	if (!reached) throw new Error("Could not reach LRCLIB");
	return null;
}

function answer(hit) {
	return {
		text: hit.instrumental ? "" : (hit.plainLyrics || "").replace(/\r\n/g, "\n").trim(),
		synced: !hit.instrumental && isTimed(hit.syncedLyrics) ? hit.syncedLyrics.replace(/\r\n/g, "\n").trim() : "",
		instrumental: hit.instrumental === true && !(hit.plainLyrics || "").trim(),
		from: "LRCLIB",
		url: Number.isFinite(hit.id) ? `https://lrclib.net/api/get/${hit.id}` : "https://lrclib.net",
	};
}

/** Whether some text is timed lyrics (LRC): lines like "[01:02.35] words". */
export function isTimed(text) {
	return typeof text === "string" && /^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/m.test(text);
}

/**
 * Timed lyrics (LRC) as lines in time order: { start, end, text } in seconds,
 * `end` being when the next line (or a pause, an empty stamped line) begins.
 */
export function timedLines(lrc) {
	if (!isTimed(lrc)) return [];
	const stamped = [];
	for (const line of lrc.replace(/\r\n?/g, "\n").split("\n")) {
		const times = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
		if (!times.length) continue;
		const text = line.replace(/\[[^\]]*\]/g, "").replace(/<\d+:\d+(?:\.\d+)?>/g, "").replace(/\s+/g, " ").trim();
		for (const t of times) stamped.push({ start: Number(t[1]) * 60 + Number(t[2].replace(":", ".")), text });
	}
	stamped.sort((a, b) => a.start - b.start);
	return stamped.map((c, i) => ({ ...c, end: stamped[i + 1] ? stamped[i + 1].start : c.start + 6 })).filter((c) => c.text);
}

/** The line being sung at `t` seconds, or -1: before the first, in a long pause, or after the last. */
export function lineAt(lines, t) {
	let hit = -1;
	let lo = 0;
	let hi = lines.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (lines[mid].start <= t + 0.15) {
			hit = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	if (hit < 0) return -1;
	// A pause marked by an empty line: once it begins, no line is being sung.
	const next = lines[hit + 1];
	if (t > lines[hit].end + 0.15 && (!next || next.start - lines[hit].end > 3)) return -1;
	return hit;
}

/** A time in seconds as LRC writes it: "01:02.35". */
export function lrcTime(seconds) {
	const cs = Math.max(0, Math.round((seconds || 0) * 100));
	const m = Math.floor(cs / 6000);
	const s = Math.floor((cs % 6000) / 100);
	return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** A time the user typed ("1:02.35", "62.4", "1:02") in seconds, or NaN. */
export function readTime(text) {
	const t = String(text || "").trim();
	let m = /^(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(t);
	if (m && Number(m[2]) < 60) return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0);
	m = /^(\d{1,4})(?:[.,](\d{1,3}))?$/.exec(t);
	if (m) return Number(m[1]) + (m[2] ? Number(`0.${m[2]}`) : 0);
	return NaN;
}

/** Lines with their times ({ start, text }) as timed lyrics (LRC), in time order. */
export function toLrc(lines) {
	return [...lines]
		.filter((l) => Number.isFinite(l.start) && l.text)
		.sort((a, b) => a.start - b.start)
		.map((l) => `[${lrcTime(l.start)}]${l.text}`)
		.join("\n");
}

/** A Google search for a song's lyrics (with its album's name when who it's by isn't known). */
export function lyricsSearchUrl(title, artist, album = "") {
	const t = tidyTitle(title);
	const m = splitTitle(t);
	const by = (artist || "").replace(/\s*-\s*Topic$/i, "") || album;
	const q = (m ? [m.artist, m.track, "lyrics"] : [by, t, "lyrics"]).filter(Boolean).join(" ");
	return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}
