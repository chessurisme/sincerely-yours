// The music player: a small bar in the corner that plays a saved song, album
// or playlist in its service's own player and goes on to the next saved one.
// It stays while you read and browse other cards.
//
// Each service's player says (by postMessage) when it has finished, where it
// can: YouTube, SoundCloud and Spotify go on by themselves. Apple Music and
// Deezer don't say, so there Next is a tap.
//
// The reader asks for a song with a "music:play" or "music:toggle" event (its
// views can't reach this controller), with the note's id.
import { nowPlaying } from "../models/now-playing.js";
import { state } from "../models/state.js";
import { cdEl } from "../views/cards/media-cards.js";
import { toast } from "../views/components/sheet.js";
import { hasMusicPlayer } from "../views/reader/music.js";
import { openReader } from "./reader/reader.js";

const MUSIC_TYPES = ["music", "album", "playlist"];
const ORIGINS = {
	youtube: "https://www.youtube-nocookie.com",
	soundcloud: "https://w.soundcloud.com",
	spotify: "https://open.spotify.com",
};

let player = null;
let frame = null;
let service = "";
let listenTimer = 0;
let heard = false;
let endCheck = 0;

/** Every saved song, album and playlist that plays here, newest first (the thread's order). */
function queue() {
	return state.notes.filter((n) => n.article && MUSIC_TYPES.includes(n.article.type) && hasMusicPlayer(n.article));
}

function serviceOf(embed) {
	if (embed.startsWith(`${ORIGINS.youtube}/`)) return "youtube";
	if (embed.startsWith(`${ORIGINS.soundcloud}/`)) return "soundcloud";
	if (embed.startsWith(`${ORIGINS.spotify}/`)) return "spotify";
	if (embed.startsWith("https://embed.music.apple.com/")) return "apple";
	return "deezer";
}

/** The player's address: playing at once, and saying when it ends where the service can. */
function playerSrc(embed, kind) {
	const url = new URL(embed);
	const p = url.searchParams;
	if (kind === "youtube") {
		p.set("autoplay", "1");
		p.set("enablejsapi", "1");
		p.set("origin", location.origin);
	}
	if (kind === "soundcloud") {
		p.set("auto_play", "true");
		p.set("visual", "false");
	}
	if (kind === "deezer") p.set("autoplay", "true");
	return url.toString();
}

const ICONS = {
	prev: '<path d="M17 18 9 12l8-6z" fill="currentColor"/><path d="M7 6v12"/>',
	next: '<path d="m7 18 8-6-8-6z" fill="currentColor"/><path d="M17 6v12"/>',
	close: '<path d="M18 6 6 18M6 6l12 12"/>',
};
function iconButton(name, label, onClick) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = `player__btn player__btn--${name}`;
	btn.setAttribute("aria-label", label);
	btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
	btn.addEventListener("click", onClick);
	return btn;
}

function buildPlayer() {
	player = document.createElement("div");
	player.className = "player";
	player.id = "player";
	player.hidden = true;
	player.setAttribute("role", "region");
	player.setAttribute("aria-label", "Music player");
	const stage = Object.assign(document.createElement("div"), { className: "player__stage" });
	const row = Object.assign(document.createElement("div"), { className: "player__row" });
	const info = document.createElement("button");
	info.type = "button";
	info.className = "player__info";
	info.setAttribute("aria-label", "Open what's playing");
	info.append(Object.assign(document.createElement("span"), { className: "player__cd" }), Object.assign(document.createElement("span"), { className: "player__words" }));
	info.addEventListener("click", () => nowPlaying.id && openReader(nowPlaying.id));
	row.append(info, iconButton("prev", "Previous", () => step(-1)), iconButton("next", "Next", () => step(1)), iconButton("close", "Stop and close the player", stop));
	player.append(stage, row);
	document.body.append(player);
}

/** The discs of what's playing turn (its cards, the reader's, the player's own); the rest stand still. */
function syncDiscs() {
	for (const cd of document.querySelectorAll(".cd[data-music-id]")) {
		cd.classList.toggle("cd--playing", !!nowPlaying.id && cd.dataset.musicId === nowPlaying.id);
	}
	for (const btn of document.querySelectorAll("[data-music-play]")) {
		const on = !!nowPlaying.id && btn.dataset.musicPlay === nowPlaying.id;
		btn.classList.toggle("is-playing", on);
		const label = btn.querySelector("[data-music-label]");
		if (label) label.textContent = on ? "Stop" : label.dataset.musicLabel;
	}
}

export function playMusic(id) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || !n.article || !hasMusicPlayer(n.article)) return;
	if (state.offline) return toast("Go online to play this");
	if (!player) buildPlayer();
	const a = n.article;
	const m = a.music;
	service = serviceOf(m.embed);
	clearInterval(listenTimer);
	clearTimeout(endCheck);
	heard = false;

	frame = document.createElement("iframe");
	frame.className = `player__frame player__frame--${service}`;
	frame.src = playerSrc(m.embed, service);
	frame.title = `${a.title || n.title || "Music"} on ${m.service || a.source}`;
	frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
	frame.referrerPolicy = "strict-origin-when-cross-origin";
	frame.addEventListener("load", () => listen(frame));
	player.querySelector(".player__stage").replaceChildren(frame);

	const cd = cdEl(a.image);
	cd.dataset.musicId = n.id;
	player.querySelector(".player__cd").replaceChildren(cd);
	const words = player.querySelector(".player__words");
	words.replaceChildren(Object.assign(document.createElement("span"), { className: "player__title", textContent: a.title || n.title || "Music" }));
	const by = [m.artist, m.service || a.source].filter((s) => typeof s === "string" && s).join(" · ");
	if (by) words.append(Object.assign(document.createElement("span"), { className: "player__by", textContent: by }));
	const many = queue().length > 1;
	player.querySelector(".player__btn--prev").disabled = !many;
	player.querySelector(".player__btn--next").disabled = !many;

	nowPlaying.id = n.id;
	player.hidden = false;
	document.documentElement.classList.add("has-player");
	syncDiscs();
}

/** The next (or, with -1, the previous) saved music, round to the start after the last. */
function step(dir) {
	const list = queue();
	if (!list.length) return stop();
	const i = list.findIndex((n) => n.id === nowPlaying.id);
	const at = i < 0 ? 0 : (i + dir + list.length) % list.length;
	playMusic(list[at].id);
}

export function stop() {
	clearInterval(listenTimer);
	clearTimeout(endCheck);
	nowPlaying.id = "";
	frame = null;
	if (player) {
		player.hidden = true;
		player.querySelector(".player__stage").replaceChildren();
	}
	document.documentElement.classList.remove("has-player");
	syncDiscs();
}

// ---- Hearing when a song ends ------------------------------------------------

function send(target, msg) {
	if (target.contentWindow) target.contentWindow.postMessage(typeof msg === "string" ? msg : JSON.stringify(msg), ORIGINS[service]);
}

/** Ask the player to tell us what it's doing; YouTube needs asking until it answers. */
function listen(target) {
	if (target !== frame) return;
	if (service === "youtube") {
		let tries = 0;
		const ask = () => {
			if (heard || target !== frame || ++tries > 20) return clearInterval(listenTimer);
			send(target, { event: "listening", id: "sincerely-yours", channel: "widget" });
		};
		clearInterval(listenTimer);
		listenTimer = setInterval(ask, 500);
		ask();
	}
}

function parse(data) {
	if (typeof data !== "string") return data && typeof data === "object" ? data : null;
	try {
		return JSON.parse(data);
	} catch (_) {
		return null;
	}
}

function ended() {
	const n = state.notes.find((x) => x.id === nowPlaying.id);
	if (n) step(1);
}

function onMessage(e) {
	if (!frame || e.source !== frame.contentWindow || e.origin !== ORIGINS[service]) return;
	const d = parse(e.data);
	if (!d) return;
	if (service === "youtube") {
		heard = true;
		const info = d.info && typeof d.info === "object" ? d.info : null;
		const playerState = d.event === "onStateChange" ? d.info : info && info.playerState;
		if (playerState !== 0) return;
		// A playlist goes on by itself: it has ended only after its last video.
		if (info && Array.isArray(info.playlist) && info.playlist.length && info.playlistIndex < info.playlist.length - 1) return;
		ended();
	}
	if (service === "soundcloud") {
		if (d.method === "ready") send(frame, { method: "addEventListener", value: "finish" });
		// A set goes on to its next track by itself; it has ended when, a moment later, nothing plays.
		if (d.method === "finish") {
			clearTimeout(endCheck);
			endCheck = setTimeout(() => frame && send(frame, { method: "isPaused" }), 2500);
		}
		if (d.method === "isPaused" && d.value === true) ended();
	}
	if (service === "spotify" && d.type === "playback_update" && d.payload) {
		const { isPaused, position, duration } = d.payload;
		const n = state.notes.find((x) => x.id === nowPlaying.id);
		// Only a song: an album or playlist goes on by itself, and its end can't be told apart.
		if (n && n.article.type === "music" && isPaused && duration > 0 && position >= duration - 1500) ended();
	}
}

export function initMusicPlayer() {
	window.addEventListener("message", onMessage);
	document.addEventListener("music:play", (e) => playMusic(e.detail && e.detail.id));
	document.addEventListener("music:toggle", (e) => {
		const id = e.detail && e.detail.id;
		if (id && id === nowPlaying.id) stop();
		else playMusic(id);
	});
	// A newly drawn reader asks for its disc and button to show what's playing.
	document.addEventListener("music:sync", syncDiscs);
}
