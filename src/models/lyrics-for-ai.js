// A music card's lyrics for the AI's summary (api/summarize.js), so it can
// say what the song is about and how it feels from its words, not only its
// name. Only lyrics LRCLIB gave (public text, services/lyrics.js) ever go:
// lyrics the person typed or pasted are their own writing and stay on the
// device. A song gives its own; an album or playlist gives each song's,
// under its name. Timing marks are taken off, and the whole is kept short.

export const MAX_LYRICS = 6000; // characters sent, as api/summarize.js reads them

const MUSIC = ["music", "album", "playlist"];

/** Lyrics without LRC timing marks ("[01:02.34]") or tag lines ("[ar: …]"), blank runs closed up. */
export function plainLyrics(text) {
	return String(text || "")
		.split("\n")
		.map((line) => line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, "").trim())
		.filter((line) => !/^\[[a-z]+:.*\]$/i.test(line))
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Whether a card is a song, album or playlist link. */
export const isMusicCard = (n) => !!(n && n.article && MUSIC.includes(n.article.type));

/** The LRCLIB lyrics a music card holds, ready to send, or "" when it has none. */
export function lyricsForAi(n) {
	if (!isMusicCard(n)) return "";
	const parts = [];
	if (n.lyricsFrom === "LRCLIB" && n.lyrics) parts.push(plainLyrics(n.lyrics));
	const tracks = n.article.music && Array.isArray(n.article.music.tracks) ? n.article.music.tracks : [];
	for (const t of tracks) {
		if (!t || t.lyricsFrom !== "LRCLIB" || !t.lyrics) continue;
		const words = plainLyrics(t.lyrics);
		if (words) parts.push(t.title ? `${t.title}:\n${words}` : words);
	}
	return parts.filter(Boolean).join("\n\n").slice(0, MAX_LYRICS).trim();
}

/** Whether a music card's summary was written before it had lyrics to read. */
export function summaryMissesLyrics(n) {
	return !!(n && n.article && n.article.summary && !n.article.lyricsRead && lyricsForAi(n));
}
