// The music player: a small bar in the corner that plays a saved song, album
// or playlist in its service's own player and goes on to the next saved one.
// It stays while you read and browse other cards.
//
// Each service's player says (by postMessage) when it has finished, where it
// can: YouTube, SoundCloud and Spotify go on by themselves. Apple Music and
// Deezer don't say, so there Next is a tap.
//
// The bar can be dragged by its handle anywhere on the screen, and it stays
// there. It can be tucked away off the side of the screen while the music goes
// on: then a small disc floats in its place. Drag the disc anywhere (it rests
// against the nearer side); tap it to bring the bar back.
//
// The reader asks for a song with a "music:play" or "music:toggle" event (its
// views can't reach this controller), with the note's id.
import { forgetTime, heardTime, nowPlaying, playingTime } from "../models/now-playing.js";
import { state } from "../models/state.js";
import { cdEl } from "../views/cards/media-cards.js";
import { toast } from "../views/components/sheet.js";
import { hasMusicPlayer } from "../views/reader/music.js";
import { go, parseHash } from "./router.js";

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
let fab = null;
let tucked = false;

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
	hide: '<path d="m9 6 6 6-6 6"/>',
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
	const grip = Object.assign(document.createElement("div"), { className: "player__grip", title: "Drag to move" });
	grip.setAttribute("aria-hidden", "true");
	const stage = Object.assign(document.createElement("div"), { className: "player__stage" });
	const row = Object.assign(document.createElement("div"), { className: "player__row" });
	const info = document.createElement("button");
	info.type = "button";
	info.className = "player__info";
	info.setAttribute("aria-label", "Open what's playing");
	info.append(Object.assign(document.createElement("span"), { className: "player__cd" }), Object.assign(document.createElement("span"), { className: "player__words" }));
	// Through the address, as a card in the thread opens, so the card's Close
	// (and the back button) can take you back to where you were.
	info.addEventListener("click", () => nowPlaying.id && parseHash().path !== `note/${nowPlaying.id}` && go(`note/${nowPlaying.id}`));
	row.append(info, iconButton("prev", "Previous", () => step(-1)), iconButton("next", "Next", () => step(1)), iconButton("hide", "Hide the player", tuck), iconButton("close", "Stop and close the player", stop));
	player.append(grip, stage, row);
	document.body.append(player);
	// Measured before it's ever moved: how high it sits off the bottom (above the tabs).
	player.hidden = false;
	floorPx = parseFloat(getComputedStyle(player).bottom) || 0;
	player.hidden = true;
	dragBar(grip, row);
	window.addEventListener("resize", () => {
		placeBar();
		if (tucked) placeFab();
	});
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

	if (fab) {
		const disc = cdEl(a.image);
		disc.dataset.musicId = n.id;
		fab.replaceChildren(disc);
		fab.setAttribute("aria-label", `Show the player: ${a.title || n.title || "Music"}`);
	}

	nowPlaying.id = n.id;
	forgetTime();
	timeChanged();
	player.hidden = false;
	placeBar(); // each service's player is its own height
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
	forgetTime();
	timeChanged();
	frame = null;
	untuck(false);
	if (player) {
		player.hidden = true;
		player.querySelector(".player__stage").replaceChildren();
	}
	document.documentElement.classList.remove("has-player");
	syncDiscs();
}

// ---- Moving the bar ----------------------------------------------------------

const BAR_KEY = "sy:player-spot";
let floorPx = 0;

/** Where the bar was left: how far across and down the screen (each 0 to 1), or null for its corner. */
function savedBarSpot() {
	try {
		const s = JSON.parse(localStorage.getItem(BAR_KEY) || "null");
		if (s && s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1) return s;
	} catch (_) {
		/* no storage: its corner */
	}
	return null;
}

/** Puts the bar where it was left, kept on the screen; or, never moved, in its corner. */
function placeBar(spot = savedBarSpot()) {
	if (!player || !spot) return;
	const [x0, x1] = xRange(player.offsetWidth);
	const [y0, y1] = yRange(player.offsetHeight);
	Object.assign(player.style, { left: `${x0 + spot.x * (x1 - x0)}px`, top: `${y0 + spot.y * (y1 - y0)}px`, right: "auto", bottom: "auto" });
}

/** Drag by the handle (or the bar's empty edges). The song's own player can't be a handle: it's another site's. */
function dragBar(grip, row) {
	let start = null;
	player.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || tucked) return;
		if (!(e.target === grip || e.target === player || e.target === row)) return;
		e.preventDefault();
		const r = player.getBoundingClientRect();
		start = { dx: e.clientX - r.left, dy: e.clientY - r.top };
		player.setPointerCapture(e.pointerId);
		player.classList.add("is-dragging");
	});
	player.addEventListener("pointermove", (e) => {
		if (!start) return;
		const [x0, x1] = xRange(player.offsetWidth);
		const [y0, y1] = yRange(player.offsetHeight);
		const x = Math.min(Math.max(e.clientX - start.dx, x0), x1);
		const y = Math.min(Math.max(e.clientY - start.dy, y0), y1);
		Object.assign(player.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto" });
	});
	const drop = () => {
		if (!start) return;
		start = null;
		player.classList.remove("is-dragging");
		const r = player.getBoundingClientRect();
		const [x0, x1] = xRange(r.width);
		const [y0, y1] = yRange(r.height);
		const spot = { x: x1 > x0 ? (r.left - x0) / (x1 - x0) : 1, y: y1 > y0 ? (r.top - y0) / (y1 - y0) : 1 };
		try {
			localStorage.setItem(BAR_KEY, JSON.stringify(spot));
		} catch (_) {
			/* fine: it just won't be remembered */
		}
	};
	player.addEventListener("pointerup", drop);
	player.addEventListener("pointercancel", drop);
}

// ---- Tucking the bar away, and the floating disc ----------------------------

const FAB_SIZE = 56;
const FAB_KEY = "sy:player-disc";

/** Where the disc rests: a side, and how far down the screen (0 to 1). */
function savedSpot() {
	try {
		const s = JSON.parse(localStorage.getItem(FAB_KEY) || "null");
		if (s && (s.side === "left" || s.side === "right") && s.y >= 0 && s.y <= 1) return s;
	} catch (_) {
		/* no storage: the default spot */
	}
	return null;
}
function saveSpot(spot) {
	try {
		localStorage.setItem(FAB_KEY, JSON.stringify(spot));
	} catch (_) {
		/* fine: it just won't be remembered */
	}
}

function gutter() {
	return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gutter")) || 16;
}
/** The highest and lowest a thing this tall may sit: clear of the top, and no lower than the bar first sits (above the tabs). */
function yRange(height = FAB_SIZE) {
	const g = gutter();
	return [g, Math.max(g, window.innerHeight - height - (floorPx || g))];
}
/** The leftmost and rightmost a thing this wide may sit. */
function xRange(width) {
	const g = gutter();
	return [g, Math.max(g, window.innerWidth - width - g)];
}

/** Puts the disc against a side at its saved height (by default where the bar was). */
function placeFab(spot = savedSpot()) {
	if (!fab) return;
	const g = gutter();
	const [top, bottom] = yRange();
	const s = spot || { side: "right", y: 1 };
	fab.style.left = `${s.side === "left" ? g : window.innerWidth - FAB_SIZE - g}px`;
	fab.style.top = `${top + s.y * (bottom - top)}px`;
}

function buildFab() {
	fab = document.createElement("button");
	fab.type = "button";
	fab.className = "player-fab";
	fab.hidden = true;
	let start = null;
	let moved = false;
	fab.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		const r = fab.getBoundingClientRect();
		start = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top };
		moved = false;
		fab.setPointerCapture(e.pointerId);
	});
	fab.addEventListener("pointermove", (e) => {
		if (!start) return;
		if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
		moved = true;
		fab.classList.add("is-dragging");
		const [top, bottom] = yRange();
		const x = Math.min(Math.max(e.clientX - start.dx, 0), window.innerWidth - FAB_SIZE);
		const y = Math.min(Math.max(e.clientY - start.dy, top), bottom);
		fab.style.left = `${x}px`;
		fab.style.top = `${y}px`;
	});
	const drop = () => {
		if (!start) return;
		start = null;
		fab.classList.remove("is-dragging");
		if (!moved) return;
		// It rests against the nearer side, at the height it was let go.
		const r = fab.getBoundingClientRect();
		const [top, bottom] = yRange();
		const spot = {
			side: r.left + FAB_SIZE / 2 < window.innerWidth / 2 ? "left" : "right",
			y: bottom > top ? (r.top - top) / (bottom - top) : 1,
		};
		saveSpot(spot);
		placeFab(spot);
	};
	fab.addEventListener("pointerup", drop);
	fab.addEventListener("pointercancel", drop);
	// A tap brings the bar back; a drag only moves the disc.
	fab.addEventListener("click", (e) => {
		if (moved) {
			moved = false;
			e.preventDefault();
			return;
		}
		untuck(true);
	});
	document.body.append(fab);
	window.addEventListener("resize", () => tucked && placeFab());
}

/** Slides the bar off the side (the music goes on) and shows the floating disc. */
function tuck() {
	if (!player || !nowPlaying.id) return;
	if (!fab) buildFab();
	const n = state.notes.find((x) => x.id === nowPlaying.id);
	const a = n && n.article;
	const disc = cdEl(a ? a.image : "");
	disc.dataset.musicId = nowPlaying.id;
	fab.replaceChildren(disc);
	fab.setAttribute("aria-label", `Show the player: ${(a && a.title) || (n && n.title) || "Music"}`);
	tucked = true;
	// It slides off the side it's nearer, and the disc (unless moved before) waits on that side, level with the bar's foot.
	const r = player.getBoundingClientRect();
	const left = r.left + r.width / 2 < window.innerWidth / 2;
	player.style.translate = `${left ? -(r.right + 24) : window.innerWidth - r.left + 24}px 0`;
	player.classList.add("player--tucked");
	player.inert = true;
	const [top, bottom] = yRange();
	const y = Math.min(Math.max(r.bottom - FAB_SIZE, top), bottom);
	placeFab(savedSpot() || { side: left ? "left" : "right", y: bottom > top ? (y - top) / (bottom - top) : 1 });
	fab.hidden = false;
	fab.focus({ preventScroll: true });
	syncDiscs();
}

/** Brings the bar back and puts the disc away. */
function untuck(focus) {
	tucked = false;
	if (fab) fab.hidden = true;
	if (!player) return;
	player.classList.remove("player--tucked");
	player.style.translate = "";
	player.inert = false;
	if (focus) player.querySelector(".player__btn--hide").focus({ preventScroll: true });
}

// ---- Hearing when a song ends, and where it is -------------------------------
// Where it is lets the Lyrics tab follow the song, line by line (views/reader/lyrics.js).

/** Tells the reader where the song is now (a "music:time" event). */
function timeChanged() {
	document.dispatchEvent(new CustomEvent("music:time", { detail: { id: nowPlaying.id } }));
}

/** Jumps the song to `seconds`, where its player lets us. */
function seek(seconds) {
	if (!frame || !Number.isFinite(seconds)) return;
	if (service === "youtube") send(frame, { event: "command", func: "seekTo", args: [seconds, true] });
	else if (service === "soundcloud") send(frame, { method: "seekTo", value: Math.round(seconds * 1000) });
	else if (service === "spotify") send(frame, { command: "seek", timestamp: seconds });
	else return;
	heardTime(seconds);
	timeChanged();
}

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
		if (info && typeof info.currentTime === "number") {
			heardTime(info.currentTime, typeof playerState === "number" ? playerState !== 1 : undefined);
			timeChanged();
		} else if (typeof playerState === "number" && nowPlaying.known) {
			heardTime(playingTime(), playerState !== 1);
			timeChanged();
		}
		if (playerState !== 0) return;
		// A playlist goes on by itself: it has ended only after its last video.
		if (info && Array.isArray(info.playlist) && info.playlist.length && info.playlistIndex < info.playlist.length - 1) return;
		ended();
	}
	if (service === "soundcloud") {
		if (d.method === "ready") for (const value of ["finish", "playProgress", "pause", "play"]) send(frame, { method: "addEventListener", value });
		if (d.method === "playProgress" && d.value && typeof d.value.currentPosition === "number") {
			heardTime(d.value.currentPosition / 1000, false);
			timeChanged();
		}
		if (d.method === "pause" || d.method === "play") {
			const at = d.value && typeof d.value.currentPosition === "number" ? d.value.currentPosition / 1000 : Math.max(0, playingTime());
			heardTime(at, d.method === "pause");
			timeChanged();
		}
		// A set goes on to its next track by itself; it has ended when, a moment later, nothing plays.
		if (d.method === "finish") {
			clearTimeout(endCheck);
			endCheck = setTimeout(() => frame && send(frame, { method: "isPaused" }), 2500);
		}
		if (d.method === "isPaused" && d.value === true) ended();
	}
	if (service === "spotify" && d.type === "playback_update" && d.payload) {
		const { isPaused, position, duration } = d.payload;
		if (typeof position === "number") {
			heardTime(position / 1000, !!isPaused);
			timeChanged();
		}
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
	// A tapped line of the lyrics: the song goes there.
	document.addEventListener("music:seek", (e) => e.detail && e.detail.id === nowPlaying.id && seek(e.detail.seconds));
}
