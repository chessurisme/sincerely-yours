// An album's or playlist's tracks read from a page's text (YouTube's or
// YouTube Music's, as Firecrawl gives it in Markdown). A page can link to each
// video more than once: its time ("4:07"), its picture, its name, and buttons
// such as "PLAY ALL" or "Shuffle" that point at the first one. Only the name
// is the track's title. YouTube Music writes the time as plain text under it.
import { CLOCK, isTrackJunk } from "./music-tracks.js";

const seconds = (clock) => clock.split(":").reduce((s, part) => s * 60 + Number(part), 0);

// A link's text in Markdown: escapes taken off, and only its first line (the
// second, when there is one, is who it's by or how many views).
const plain = (s) =>
	(s || "")
		.replace(/\\([\s\S])/g, "$1")
		.split(/\n/)
		.map((l) => l.replace(/\s+/g, " ").trim())
		.find(Boolean) || "";

/**
 * The tracks a page's Markdown links to, in the order they first appear:
 * `[{ n, title, artist, duration, preview, videoId }]`. A link's own title
 * (`[text](url "title")`, which YouTube puts on a video's name) counts too.
 */
export function tracksFromMarkdown(md) {
	const byId = new Map();
	const link = /(!?)\[((?:\\[\s\S]|[^[\]\\]){1,400})\]\((https:\/\/(?:www\.|music\.|m\.)?youtube\.com\/watch\?(?:[^)\s]*?&)?v=([\w-]{11})[^)\s]*)(?:\s+"((?:\\.|[^"\\])*)")?\)/g;
	const text = String(md || "");
	const all = [...text.matchAll(link)];
	all.forEach((m, i) => {
		// A picture, not a link.
		if (m[1]) return;
		const words = plain(m[2]);
		const hint = plain(m[5]);
		let t = byId.get(m[4]);
		if (!t) byId.set(m[4], (t = { videoId: m[4], title: "", duration: null }));
		if (CLOCK.test(words) && t.duration == null) t.duration = seconds(words);
		const name = !isTrackJunk(words) ? words : !isTrackJunk(hint) ? hint : "";
		if (name && !t.title) t.title = name;
		// The plain lines up to the next link: a time there is this track's ("2M plays", then "3:10").
		if (t.duration == null) {
			const after = text.slice(m.index + m[0].length, i + 1 < all.length ? all[i + 1].index : undefined);
			const clock = after.split("\n").map((l) => l.trim()).find((l) => CLOCK.test(l));
			if (clock) t.duration = seconds(clock);
		}
	});
	return [...byId.values()].filter((t) => t.title).map((t, i) => ({ n: i + 1, title: t.title, artist: "", duration: t.duration, preview: "", videoId: t.videoId }));
}
