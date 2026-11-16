// Music.
//
// A song, album or playlist: the service's own player (it loads only when
// asked for), then the tracks, each with its 30-second preview where the
// service gives one.
import { cardCount, cardText, clock } from "../../utils/format.js";
import { isTrackJunk } from "../../models/music-tracks.js";
import { isLocalAudio } from "../../models/note.js";
import { escapeHTML } from "../../utils/html.js";
import { logo } from "../icons/logos.js";

// Only these players are ever put on the page.
const PLAYER_RE = /^https:\/\/(?:open\.spotify\.com\/embed\/|embed\.music\.apple\.com\/|widget\.deezer\.com\/widget\/|w\.soundcloud\.com\/player\/|www\.youtube-nocookie\.com\/embed\/)/;
let previewAudio = null;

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
	// Each keeps its place in the card's list (`at`), where its lyrics are kept.
	// A button's or a time's words, read by older versions as a track, are left out.
	const tracks = (Array.isArray(m.tracks) ? m.tracks : []).map((t, at) => ({ t, at })).filter(({ t }) => t && typeof t.title === "string" && !isTrackJunk(t.title));
	const withLyrics = n.article.type === "album";
	const inPlayer = hasMusicPlayer(n.article);
	if (tracks.length) {
		const list = document.createElement("ol");
		list.className = "tracks";
		list.dataset.musicId = n.id;
		tracks.forEach(({ t, at }, i) => {
			const li = document.createElement("li");
			li.className = "tracks__row";
			const num = Object.assign(document.createElement("span"), { className: "tracks__n", textContent: String((tracks.length === m.tracks.length && cardCount(t.n)) || i + 1) });
			const main = document.createElement("span");
			main.className = "tracks__main";
			main.append(Object.assign(document.createElement("span"), { className: "tracks__title", textContent: t.title }));
			if (cardText(t.artist) && t.artist !== m.artist) main.append(Object.assign(document.createElement("span"), { className: "tracks__artist", textContent: t.artist }));
			const len = Object.assign(document.createElement("span"), { className: "tracks__len", textContent: clock(t.duration) });
			// The buttons at the side: Lyrics (an album's, put in by views/reader/track-lyrics.js), then Play.
			const side = Object.assign(document.createElement("span"), { className: "tracks__side" });
			li.append(num, main, len, side);
			if (withLyrics) li.dataset.track = String(at);
			// A 30-second preview plays in place; a YouTube song plays in the app's player, the album going on from it.
			const preview = /^https:\/\/(?:p\.scdn\.co|audio-ssl\.itunes\.apple\.com|[\w-]+\.dzcdn\.net|cdns-preview-[\w-]+\.dzcdn\.net)\//.test(t.preview || "") ? t.preview : "";
			const video = inPlayer && /^[\w-]{11}$/.test(t.videoId || "") ? t.videoId : "";
			if (!preview && !video) return list.append(li);
			const btn = Object.assign(document.createElement("button"), { type: "button", className: "tracks__play", title: preview ? "Play a preview" : "Play" });
			btn.setAttribute("aria-label", `${preview ? "Play a preview of" : "Play"} ${t.title}`);
			btn.innerHTML = '<svg class="tracks__icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg><svg class="tracks__icon-stop" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>';
			side.append(btn);
			if (video) {
				// The player marks the row of the song it's on (controllers/music-player.js: syncDiscs).
				li.dataset.video = video;
				btn.addEventListener("click", () => document.dispatchEvent(new CustomEvent("music:toggle", { detail: { id: n.id, video } })));
				return list.append(li);
			}
			btn.addEventListener("click", () => {
				const same = previewAudio && previewAudio.src === preview && !previewAudio.paused;
				if (previewAudio) previewAudio.pause();
				list.querySelectorAll(".tracks__row--playing").forEach((r) => r.classList.remove("tracks__row--playing"));
				if (same) return;
				previewAudio = new Audio(preview);
				previewAudio.play().catch(() => {});
				li.classList.add("tracks__row--playing");
				previewAudio.addEventListener("ended", () => li.classList.remove("tracks__row--playing"));
			});
			list.append(li);
		});
		wrap.append(list);
	}
	return wrap;
}
