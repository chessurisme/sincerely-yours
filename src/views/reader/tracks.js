// An album's or playlist's songs in the reader (./music.js): each by name, with
// its Lyrics button (an album's, put in by ./track-lyrics.js) and its Play at
// the side. Loaded when a music card opens, so the app's first load doesn't
// carry it.
import { isTrackJunk } from "../../models/music-tracks.js";
import { cardCount, cardText, clock } from "../../utils/format.js";
import { escapeHTML } from "../../utils/html.js";
import { hasMusicPlayer } from "./music.js";

let previewAudio = null;

/** Puts card `n`'s songs in its music viewer `wrap`. */
export function fillTracks(wrap, n) {
	const m = n.article.music;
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
		// The rows are in: the player lights the one it is on, and an album gets its lyrics buttons.
		document.dispatchEvent(new CustomEvent("music:sync"));
		if (withLyrics) import("./track-lyrics.js").then((t) => t.fillAlbum(n));
	} else if (n.article.type !== "music") {
		// No song list, or only one an older version misread (PLAY ALL, Shuffle, times): reading the link again fills it.
		wrap.insertAdjacentHTML("beforeend", `<p class="tracks__none">The songs couldn't be read. <button type="button" class="tracks__again" data-card-refresh="${escapeHTML(n.id)}">Refresh the card</button></p>`);
	}
}
