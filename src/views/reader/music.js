// Music.
//
// A song, album or playlist: the service's own player (it loads only when
// asked for), then the tracks (./tracks.js), each with its 30-second preview
// where the service gives one.
import { isLocalAudio } from "../../models/note.js";
import { escapeHTML } from "../../utils/html.js";
import { logo } from "../icons/logos.js";

// Only these players are ever put on the page.
const PLAYER_RE = /^https:\/\/(?:open\.spotify\.com\/embed\/|embed\.music\.apple\.com\/|widget\.deezer\.com\/widget\/|w\.soundcloud\.com\/player\/|www\.youtube-nocookie\.com\/embed\/)/;

/** Whether a song, album or playlist plays right on its card in the reader (its "Play on …" button). */
export function hasMusicPlayer(a) {
	return !!(a && a.music && PLAYER_RE.test(a.music.embed || ""));
}

/**
 * Whether a card plays in the app's music player: a song, album or playlist
 * with a player of its service's, or a recording kept in the note (an
 * "audio" card).
 */
export function isPlayable(n) {
	return !!n && ((!!n.article && ["music", "album", "playlist"].includes(n.article.type) && hasMusicPlayer(n.article)) || isLocalAudio(n));
}

/** The note asks the app's music player (controllers/music-player.js) to play it, or stop. */
function toggleMusic(id) {
	document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id } }));
}

export function musicViewerEl(n) {
	const m = n.article.music;
	const wrap = document.createElement("div");
	wrap.className = "music";
	if (hasMusicPlayer(n.article)) {
		const play = document.createElement("button");
		play.type = "button";
		play.className = "music__open";
		play.dataset.musicPlay = n.id;
		const label = `Play on ${m.service || n.article.source}`;
		play.innerHTML = `${logo(m.service === "Spotify" ? "" : "", "music__logo")}<svg class="icon icon--16 music__icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg><svg class="icon icon--16 music__icon-stop" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg><span data-music-label="${escapeHTML(label)}">${escapeHTML(label)}</span>`;
		// It plays in the player in the corner, which stays while you read on and goes on to the next saved music.
		play.addEventListener("click", () => toggleMusic(n.id));
		wrap.append(play);
		// The button shows whether this is what's playing, once it's on the page.
		requestAnimationFrame(() => document.dispatchEvent(new CustomEvent("music:sync")));
	}
	// The songs, once their file is in: the app's first load doesn't carry them.
	import("./tracks.js").then((t) => t.fillTracks(wrap, n));
	return wrap;
}
