// Lyrics, for free, from LRCLIB (https://lrclib.net): an open database of
// lyrics with a public API that needs no key and lets a browser ask it
// directly. A song card's title and artist are often untidy ("Daughter -
// Medicine (Sound Remedy Remix)" by "SOUND REMEDY", "… (Official Video)"),
// so a few readings of them are tried in turn, the closest first.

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

/** The ways to ask for a song, closest first: { track, artist } or { q }. */
export function lyricsQueries(title, artist) {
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
 * The lyrics of a song: { text, instrumental, from: "LRCLIB", url } when
 * LRCLIB has them, or null when it has none. Throws when LRCLIB can't be
 * reached (offline, down), so the caller can say "try again".
 */
export async function findLyrics(title, artist) {
	let reached = false;
	for (const query of lyricsQueries(title, artist)) {
		const params = query.q ? { q: query.q } : { track_name: query.track, artist_name: query.artist };
		let list;
		try {
			const res = await fetch(`${API}?${new URLSearchParams(params)}`, { headers: { Accept: "application/json" } });
			if (!res.ok) continue;
			list = await res.json();
			reached = true;
		} catch (_) {
			continue;
		}
		if (!Array.isArray(list)) continue;
		const hit = list.find((r) => r && typeof r.plainLyrics === "string" && r.plainLyrics.trim()) || list.find((r) => r && r.instrumental === true);
		if (!hit) continue;
		return {
			text: hit.instrumental ? "" : hit.plainLyrics.replace(/\r\n/g, "\n").trim(),
			instrumental: hit.instrumental === true && !(hit.plainLyrics || "").trim(),
			from: "LRCLIB",
			url: Number.isFinite(hit.id) ? `https://lrclib.net/api/get/${hit.id}` : "https://lrclib.net",
		};
	}
	if (!reached) throw new Error("Could not reach LRCLIB");
	return null;
}

/** A Google search for a song's lyrics. */
export function lyricsSearchUrl(title, artist) {
	const t = tidyTitle(title);
	const m = splitTitle(t);
	const q = (m ? [m.artist, m.track, "lyrics"] : [(artist || "").replace(/\s*-\s*Topic$/i, ""), t, "lyrics"]).filter(Boolean).join(" ");
	return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}
