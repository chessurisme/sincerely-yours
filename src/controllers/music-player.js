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
// A recording or song kept in a note (an "audio" card) plays here too, in the
// browser's own player, in the same queue as the links.
//
// What plays next is the queue: every song, album, playlist and recording
// saved, or only the ones in one Index, its sections' too, in the order its page
// shows them (the Index's Play button). A song started from an Index's page,
// or from a card opened there, keeps to that Index as well. Playing a card
// from anywhere else goes back to all.
//
// The reader asks for a song with a "music:play" or "music:toggle" event (its
// views can't reach this controller), with the note's id, and for one song
// of a YouTube album or playlist, its `video` to start from. An Index's page
// asks for its music with "music:queue" ({ index: id }).
import { forgetTime, heardTime, nowPlaying, playingTime } from "../models/now-playing.js";
import * as attView from "../views/attachments.js";
import * as attFiles from "../services/attachments.js";
import { isLocalAudio, soloFile } from "../models/note.js";
import { findIndex, indexNotes } from "../models/indexes.js";
import { state } from "../models/state.js";
import { cdEl } from "../views/cards/media-cards.js";
import { toast } from "../views/components/sheet.js";
import { isPlayable } from "../views/reader/music.js";
import { go, parseHash } from "./router.js";

const ORIGINS = {
	youtube: "https://www.youtube-nocookie.com",
	soundcloud: "https://w.soundcloud.com",
	spotify: "https://open.spotify.com",
};

let player = null;
let frame = null;
// A recording kept in a note plays in an <audio> of its own, not a service's frame.
let audio = null;
let service = "";
let listenTimer = 0;
let heard = false;
let endCheck = 0;
// Where a YouTube album or playlist is (its videos and which one), as it last said.
let ytList = null;
// Songs skipped in a row because they can't play here; a whole queue of them stops.
let skips = 0;
let fab = null;
let tucked = false;

/**
 * What plays, in order: every saved song, album, playlist and recording,
 * newest first (the thread's order); or, playing an Index, only the ones in it,
 * in its page's order.
 */
function queue() {
	if (nowPlaying.scope && !findIndex(nowPlaying.scope)) nowPlaying.scope = ""; // the Index was deleted meanwhile
	return (nowPlaying.scope ? indexNotes(nowPlaying.scope) : state.notes).filter(isPlayable);
}

/**
 * The Index a song is started from: the one on its page, or the one a card open
 * now was opened from; "" anywhere else, or when the song isn't in it.
 */
function scopeFor(id) {
	const { path } = parseHash();
	const from = path.startsWith("index/") ? path : path === `note/${id}` ? history.state?.syFrom || "" : "";
	const index = from.startsWith("index/") ? from.slice(6) : "";
	return index && findIndex(index) && indexNotes(index).some((n) => n.id === id) ? index : "";
}

/** Plays an Index's music from the top, or everything saved. */
export function playQueue(indexId = "") {
	const was = nowPlaying.scope;
	nowPlaying.scope = indexId && findIndex(indexId) ? indexId : "";
	const list = queue();
	if (!list.length) {
		nowPlaying.scope = was;
		return toast(indexId ? "There's no music in this Index to play" : "Save a song or a recording, and it will play here");
	}
	// Offline, the first thing that can play: a recording kept on this device.
	const first = state.offline ? list.find(isLocalAudio) : list[0];
	if (!first) {
		nowPlaying.scope = was;
		return toast("Go online to play this");
	}
	playMusic(first.id, { keepScope: true });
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
	// An album's song list: the row of the song it's on.
	for (const row of document.querySelectorAll(".tracks[data-music-id] .tracks__row[data-video]")) {
		row.classList.toggle("tracks__row--playing", !!nowPlaying.video && row.closest(".tracks").dataset.musicId === nowPlaying.id && row.dataset.video === nowPlaying.video);
	}
	for (const btn of document.querySelectorAll("[data-music-play]")) {
		const on = !!nowPlaying.id && btn.dataset.musicPlay === nowPlaying.id;
		btn.classList.toggle("is-playing", on);
		const label = btn.querySelector("[data-music-label]");
		if (label) label.textContent = on ? "Stop" : label.dataset.musicLabel;
	}
	// An open Index page: its Play button, and the row of the song it's on (controllers/indexes.js).
	document.dispatchEvent(new CustomEvent("music:changed"));
}

/** The name of the song a YouTube album or playlist is on, in the player, when it's one of the card's. */
function showSong(n) {
	const t = nowPlaying.video && ((n && n.article && n.article.music && n.article.music.tracks) || []).find((x) => x && x.videoId === nowPlaying.video);
	const title = player && player.querySelector(".player__title");
	if (title && t && typeof t.title === "string") title.textContent = t.title;
}

export function playMusic(id, { keepScope = false, video = "" } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || !isPlayable(n)) return;
	const file = isLocalAudio(n) ? soloFile(n) : null;
	if (!file && state.offline) return toast("Go online to play this");
	// Started from an Index, it keeps to that one. A card from outside the Index that's playing: back to everything saved.
	if (!keepScope) {
		const from = scopeFor(id);
		if (from) nowPlaying.scope = from;
		else if (nowPlaying.scope && !queue().some((x) => x.id === id)) nowPlaying.scope = "";
	}
	if (!player) buildPlayer();
	const a = n.article || null;
	const m = (a && a.music) || {};
	const name = (a && a.title) || n.title || (file && file.name) || "Music";
	clearInterval(listenTimer);
	clearTimeout(endCheck);
	heard = false;
	ytList = null;
	if (audio) audio.pause();
	audio = null;
	frame = null;
	attView.stopAudio(); // a recording playing on its own card gives way

	if (file) {
		service = "file";
		const el = document.createElement("audio");
		el.className = "player__audio";
		el.controls = true;
		el.autoplay = true;
		el.preload = "auto";
		el.muted = silenced;
		el.setAttribute("aria-label", name);
		audio = el;
		const told = () => {
			if (audio !== el) return;
			heardTime(el.currentTime, el.paused);
			timeChanged();
		};
		for (const ev of ["timeupdate", "play", "pause", "seeked"]) el.addEventListener(ev, told);
		el.addEventListener("ended", () => audio === el && ended());
		player.querySelector(".player__stage").replaceChildren(el);
		attFiles.urlFor(file.id).then((url) => {
			if (audio !== el) return;
			if (!url) return toast("That recording isn't on this device yet");
			el.src = url;
			el.play().catch(() => {}); // the browser may want a tap first: its own play button is there
		});
	} else {
		service = serviceOf(m.embed);
		frame = document.createElement("iframe");
		frame.className = `player__frame player__frame--${service}`;
		// One song of an album or playlist: it starts there, and the list goes on from it.
		const list = service === "youtube" && /^[\w-]{11}$/.test(video) ? new URL(m.embed).searchParams.get("list") : null;
		frame.src = playerSrc(list ? `${ORIGINS.youtube}/embed/${video}?list=${encodeURIComponent(list)}` : m.embed, service);
		frame.title = `${name} on ${m.service || a.source}`;
		frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
		frame.referrerPolicy = "strict-origin-when-cross-origin";
		frame.addEventListener("load", () => listen(frame));
		player.querySelector(".player__stage").replaceChildren(frame);
	}

	const cd = cdEl(a ? a.image : "");
	cd.dataset.musicId = n.id;
	player.querySelector(".player__cd").replaceChildren(cd);
	const words = player.querySelector(".player__words");
	words.replaceChildren(Object.assign(document.createElement("span"), { className: "player__title", textContent: name }));
	// The Index it plays from comes first, where a narrow player still shows it.
	const index = nowPlaying.scope ? findIndex(nowPlaying.scope) : null;
	const by = [index ? `From ${index.name}` : "", m.artist, file ? "Recording" : m.service || a.source, !index && queue().length > 1 ? "All songs" : ""].filter((s) => typeof s === "string" && s).join(" · ");
	if (by) words.append(Object.assign(document.createElement("span"), { className: "player__by", textContent: by }));
	const many = queue().length > 1;
	player.querySelector(".player__btn--prev").disabled = !many;
	player.querySelector(".player__btn--next").disabled = !many;

	if (fab) {
		const disc = cdEl(a ? a.image : "");
		disc.dataset.musicId = n.id;
		fab.replaceChildren(disc);
		fab.setAttribute("aria-label", `Show the player: ${name}`);
	}

	nowPlaying.id = n.id;
	forgetTime();
	nowPlaying.video = frame && service === "youtube" && /^[\w-]{11}$/.test(video) ? video : "";
	showSong(n);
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
	playMusic(list[at].id, { keepScope: true });
}

export function stop() {
	clearInterval(listenTimer);
	ytList = null;
	clearTimeout(endCheck);
	nowPlaying.id = "";
	nowPlaying.video = "";
	forgetTime();
	timeChanged();
	frame = null;
	if (audio) audio.pause();
	audio = null;
	nowPlaying.scope = "";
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
	fab.style.setProperty("--disc-x", `${s.side === "left" ? g : window.innerWidth - FAB_SIZE - g}px`);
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
		fab.style.setProperty("--disc-x", `${x}px`);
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
		const sideWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side-w")) || 0;
		const spot = {
			side: r.left + FAB_SIZE / 2 < (window.innerWidth + sideWidth) / 2 ? "left" : "right",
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

/** Hides the bar while playing and shows the floating disc. */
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
	// The disc waits on the nearer side, level with the bar's foot.
	const r = player.getBoundingClientRect();
	const left = r.left + r.width / 2 < window.innerWidth / 2;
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
	if (!Number.isFinite(seconds)) return;
	if (audio) audio.currentTime = seconds;
	else if (!frame) return;
	else if (service === "youtube") send(frame, { event: "command", func: "seekTo", args: [seconds, true] });
	else if (service === "soundcloud") send(frame, { method: "seekTo", value: Math.round(seconds * 1000) });
	else if (service === "spotify") send(frame, { command: "seek", timestamp: seconds });
	else return;
	heardTime(seconds);
	timeChanged();
}

// A muted tab (models/tabs.js) silences the player while it is in front: a
// recording's own <audio>, and the services that take a mute command.
let silenced = false;
function mute(on) {
	silenced = !!on;
	if (audio) audio.muted = silenced;
	else if (!frame) return;
	else if (service === "youtube") send(frame, { event: "command", func: silenced ? "mute" : "unMute", args: [] });
	else if (service === "soundcloud") send(frame, { method: "setVolume", value: silenced ? 0 : 100 });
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

/**
 * YouTube won't play this video here: one only for YouTube Music Premium
 * members, one its owner keeps off other sites (101, 150), or one gone (100).
 * An album or playlist goes on to its next song; anything else, to the next
 * saved music. When nothing in the queue can play, the player stops.
 */
function cantPlay(code) {
	const why = code === 100 ? "That video is gone from YouTube" : code === 101 || code === 150 || code === 152 || code === 153 ? "That song plays only on YouTube (it may need Music Premium)" : "YouTube couldn't play that song";
	const many = queue().length;
	if (++skips > Math.max(many, ytList ? ytList.videos.length : 0)) {
		skips = 0;
		stop();
		return toast(`${why}, and nothing else here would play`);
	}
	if (ytList && ytList.at < ytList.videos.length - 1) {
		ytList.at += 1;
		send(frame, { event: "command", func: "nextVideo", args: [] });
		return toast(`${why}. Skipped to the next one.`);
	}
	if (many > 1) {
		toast(`${why}. Skipped to the next one.`);
		return step(1);
	}
	skips = 0;
	toast(why);
}

function onMessage(e) {
	if (!frame || e.source !== frame.contentWindow || e.origin !== ORIGINS[service]) return;
	const d = parse(e.data);
	if (!d) return;
	if (service === "youtube") {
		heard = true;
		if (d.event === "onError") return cantPlay(d.info);
		const info = d.info && typeof d.info === "object" ? d.info : null;
		if (info && Array.isArray(info.playlist) && info.playlist.length) ytList = { videos: info.playlist, at: typeof info.playlistIndex === "number" ? info.playlistIndex : ytList ? ytList.at : 0 };
		else if (info && typeof info.playlistIndex === "number" && ytList) ytList.at = info.playlistIndex;
		const playerState = d.event === "onStateChange" ? d.info : info && info.playerState;
		// The list went on to another song: its row and name.
		const on = info && info.videoData && typeof info.videoData.video_id === "string" ? info.videoData.video_id : "";
		if (on && on !== nowPlaying.video) {
			nowPlaying.video = on;
			showSong(state.notes.find((x) => x.id === nowPlaying.id));
			syncDiscs();
		}
		if (info && typeof info.currentTime === "number") {
			heardTime(info.currentTime, typeof playerState === "number" ? playerState !== 1 : undefined);
			timeChanged();
		} else if (typeof playerState === "number" && nowPlaying.known) {
			heardTime(playingTime(), playerState !== 1);
			timeChanged();
		}
		if (playerState === 1) skips = 0;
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
		if (n && n.article && n.article.type === "music" && isPaused && duration > 0 && position >= duration - 1500) ended();
	}
}

export function initMusicPlayer() {
	window.addEventListener("message", onMessage);
	document.addEventListener("music:play", (e) => e.detail && playMusic(e.detail.id, { video: e.detail.video || "" }));
	// An Index's Play (or Stop, while its music is on).
	document.addEventListener("music:queue", (e) => {
		const index = (e.detail && e.detail.index) || "";
		if (index && nowPlaying.id && nowPlaying.scope === index) stop();
		else playQueue(index);
	});
	document.addEventListener("music:toggle", (e) => {
		const { id, video = "" } = e.detail || {};
		// A song's own Play stops only that song; another song of the same album starts there.
		if (id && id === nowPlaying.id && (!video || video === nowPlaying.video)) stop();
		else playMusic(id, { video });
	});
	// A newly drawn reader asks for its disc and button to show what's playing.
	document.addEventListener("music:sync", syncDiscs);
	document.addEventListener("music:mute", (e) => mute(e.detail && e.detail.muted));
	// A tapped line of the lyrics: the song goes there.
	document.addEventListener("music:seek", (e) => e.detail && e.detail.id === nowPlaying.id && seek(e.detail.seconds));
}
