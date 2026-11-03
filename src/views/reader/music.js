// Music.
//
// A song, album or playlist: the service's own player (it loads only when
// asked for), then the tracks, each with its 30-second preview where the
// service gives one.
import { state } from "../../models/state.js";
import { cardCount, cardText, clock } from "../../utils/format.js";
import { escapeHTML } from "../../utils/html.js";
import { toast } from "../components/sheet.js";
import { logo } from "../icons/logos.js";

// Only these players are ever put on the page.
const PLAYER_RE = /^https:\/\/(?:open\.spotify\.com\/embed\/|embed\.music\.apple\.com\/|widget\.deezer\.com\/widget\/|w\.soundcloud\.com\/player\/|www\.youtube-nocookie\.com\/embed\/)/;
let previewAudio = null;

/** Whether a song, album or playlist plays right on its card in the reader (its "Play on …" button). */
export function hasMusicPlayer(a) {
	return !!(a && a.music && PLAYER_RE.test(a.music.embed || ""));
}

export function musicViewerEl(n) {
	const m = n.article.music;
	const wrap = document.createElement("div");
	wrap.className = "music";
	if (hasMusicPlayer(n.article)) {
		const play = document.createElement("button");
		play.type = "button";
		play.className = "music__open";
		play.innerHTML = `${logo(m.service === "Spotify" ? "" : "", "music__logo")}<svg class="icon icon--16" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg><span>Play on ${escapeHTML(m.service || n.article.source)}</span>`;
		play.addEventListener("click", () => {
			if (state.offline) return toast("Go online to play this");
			const frame = document.createElement("iframe");
			frame.className = `music__player${n.article.type === "music" && m.service === "Spotify" ? " music__player--short" : ""}`;
			frame.src = m.embed;
			frame.title = `${n.article.title} on ${m.service}`;
			frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
			frame.loading = "lazy";
			frame.referrerPolicy = "strict-origin-when-cross-origin";
			play.replaceWith(frame);
		});
		wrap.append(play);
	}
	const tracks = (Array.isArray(m.tracks) ? m.tracks : []).filter((t) => t && typeof t.title === "string" && t.title);
	if (tracks.length) {
		const list = document.createElement("ol");
		list.className = "tracks";
		tracks.forEach((t, i) => {
			const li = document.createElement("li");
			li.className = "tracks__row";
			const num = Object.assign(document.createElement("span"), { className: "tracks__n", textContent: String(cardCount(t.n) || i + 1) });
			const main = document.createElement("span");
			main.className = "tracks__main";
			main.append(Object.assign(document.createElement("span"), { className: "tracks__title", textContent: t.title }));
			if (cardText(t.artist) && t.artist !== m.artist) main.append(Object.assign(document.createElement("span"), { className: "tracks__artist", textContent: t.artist }));
			const len = Object.assign(document.createElement("span"), { className: "tracks__len", textContent: clock(t.duration) });
			li.append(num, main, len);
			// A preview plays in place; a YouTube track opens on YouTube.
			const preview = /^https:\/\/(?:p\.scdn\.co|audio-ssl\.itunes\.apple\.com|[\w-]+\.dzcdn\.net|cdns-preview-[\w-]+\.dzcdn\.net)\//.test(t.preview || "") ? t.preview : "";
			if (preview) {
				const btn = document.createElement("button");
				btn.type = "button";
				btn.className = "tracks__play";
				btn.setAttribute("aria-label", `Play a preview of ${t.title}`);
				btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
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
				li.prepend(btn);
				num.remove();
			} else if (/^[\w-]{11}$/.test(t.videoId || "")) {
				const a = document.createElement("a");
				a.className = "tracks__title";
				a.href = `https://music.youtube.com/watch?v=${t.videoId}`;
				a.target = "_blank";
				a.rel = "noopener";
				a.textContent = t.title;
				main.firstChild.replaceWith(a);
			}
			list.append(li);
		});
		wrap.append(list);
	}
	return wrap;
}
