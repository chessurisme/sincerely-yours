// The Lyrics tab beside a song, an album or a recording kept in a note: the
// first tab on those cards, open when they open. It shows the lyrics kept
// in the note (found on LRCLIB, pasted or written by the user); while
// they're looked for, a few shining lines; when none are found, a way to
// search Google for them and paste them in (controllers/reader/lyrics.js).
//
// Timed lyrics (from LRCLIB) follow the song while the player plays it, as
// in a music app: the line being sung is bright, the ones sung are dimmed,
// and the pane scrolls to keep the line in view, unless the user is
// scrolling it. A tapped line jumps the song there.
import { isLocalAudio, isSongLink, soloFile } from "../../models/note.js";
import { nowPlaying, playingTime } from "../../models/now-playing.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { lineAt, lyricsSearchUrl, timedLines } from "../../services/lyrics.js";
import { $ } from "../dom.js";
import { isSyncing, stopSyncing } from "./lyrics-sync.js";
import { hasMusicPlayer } from "./music.js";

const box = $("#lyrics");

// What the open card's lyrics are doing, by note id, for this session:
// "finding", "none" (LRCLIB has none), "instrumental", "unreachable".
export const lyricsStatus = new Map();

// The album song whose lyrics the tab shows, by note id, for this session:
// its place in `article.music.tracks`. None: the album's own lyrics. Those
// songs' lyrics are drawn by ./track-lyrics.js, loaded when an album opens.
export const shownTrack = new Map();

/** Whether a card has a Lyrics tab: a song, an album, or a recording kept in the note. */
export function hasLyricsTab(n) {
	return !!n && (isSongLink(n) || isLocalAudio(n) || (!!n.article && n.article.type === "album"));
}

/** Whether a card's lyrics can be synced to its song: a song link that plays in the app's player. */
export function canSync(n) {
	return isSongLink(n) && !!n.lyrics && hasMusicPlayer(n.article);
}

/** The song's name and who it's by, for looking its lyrics up. */
export function songOf(n) {
	const a = n.article;
	const file = !a && soloFile(n);
	const title = n.title || (a && a.title) || (file ? file.name.replace(/\.[^.]+$/, "") : "");
	const artist = (a && a.music && typeof a.music.artist === "string" && a.music.artist) || "";
	return { title, artist };
}

export function button(action, label, icon, primary = false) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `lyrics__btn${primary ? " lyrics__btn--primary" : ""}`;
	b.dataset.lyrics = action;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${icon}" /></svg><span></span>`;
	b.lastElementChild.textContent = label;
	return b;
}

export const say = (text) => Object.assign(document.createElement("p"), { className: "lyrics__say", textContent: text });
export const btns = (...list) => {
	const row = document.createElement("div");
	row.className = "lyrics__btns";
	row.append(...list);
	return row;
};

/** Draws the Lyrics tab for card `n`. */
export function fillLyrics(n) {
	// Being synced by hand (./lyrics-sync.js): left as it is until saved or cancelled.
	if (n && isSyncing(n.id)) return;
	stopSyncing();
	$("#tab-lyrics").hidden = !hasLyricsTab(n);
	if (!hasLyricsTab(n)) return box.replaceChildren();
	if (n.article && n.article.type === "album") {
		// Each song's lyrics button lit or not, and the song's lyrics when one is picked.
		import("./track-lyrics.js").then((m) => m.fillAlbum(n));
		if (shownTrack.has(n.id)) return;
	}
	if (n.lyrics) {
		const lines = timedLines(n.lyricsSynced);
		const text = lines.length ? timedText(lines) : Object.assign(document.createElement("p"), { className: "lyrics__text", textContent: n.lyrics });
		const parts = [text];
		if (lines.length) parts.unshift(Object.assign(say("Play the song, and the lyrics follow along."), { className: "lyrics__say lyrics__hint" }));
		if (n.lyricsFrom === "LRCLIB") {
			const from = document.createElement("p");
			from.className = "lyrics__from";
			from.innerHTML = 'Lyrics from <a href="https://lrclib.net" target="_blank" rel="noopener noreferrer">LRCLIB</a>';
			parts.push(from);
		}
		const row = btns(button("copy", "Copy", "copy"), button("edit", "Edit", "pencil"));
		// The timing, by hand: only where the song plays here, so the lyrics can follow it.
		if (canSync(n)) row.append(Object.assign(button("sync", lines.length ? "Fix timing" : "Sync", "music-note"), { title: "Set when each line begins, so the lyrics follow the song" }));
		parts.push(row);
		box.replaceChildren(...parts);
		followSong(n);
		return;
	}
	const status = lyricsStatus.get(n.id);
	const google = Object.assign(button("google", "Search on Google", "search", true), { title: "Opens Google in a new tab: copy the lyrics there, then Paste lyrics here" });
	google.dataset.url = lyricsSearchUrl(songOf(n).title, songOf(n).artist);
	const paste = button("paste", "Paste lyrics", "clipboard");
	const write = button("edit", "Write them", "pencil");
	if (status === "finding") {
		const lines = document.createElement("div");
		lines.className = "lyrics__finding";
		lines.setAttribute("aria-hidden", "true");
		for (let i = 0; i < 6; i++) lines.append(document.createElement("span"));
		return box.replaceChildren(say("Looking for the lyrics…"), lines);
	}
	if (status === "instrumental") return box.replaceChildren(say("This one is an instrumental: it has no lyrics."), btns(write));
	if (status === "unreachable") return box.replaceChildren(say("The lyrics couldn't be looked up just now."), btns(button("find", "Try again", "refresh", true), google, paste));
	// Not found, or a card that isn't looked up by itself (an album, a recording).
	const words = status === "none" ? "No lyrics found for this one. Search for them, copy them, then paste them here." : "Search for the lyrics, copy them, then paste them here.";
	return box.replaceChildren(say(words), btns(google, paste, write));
}

// ---- Following the song -------------------------------------------------------

// Each drawn set of timed lyrics, and its lines' times.
const timesOf = new WeakMap();

/** Timed lyrics as lines, each knowing when it's sung. */
function timedText(lines) {
	const text = document.createElement("div");
	text.className = "lyrics__text lyrics__text--timed";
	for (const l of lines) {
		const line = Object.assign(document.createElement("span"), { className: "lyrics__line", textContent: l.text });
		line.dataset.at = String(l.start);
		text.append(line);
	}
	timesOf.set(text, lines);
	return text;
}

const pane = box.closest(".notes-pane") || box.parentElement;
let frame = 0;
let shown = -2;
let shownIn = null;
let handScrolledAt = -1e9;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The user scrolling the lyrics: they're left where they're put for a while.
for (const ev of ["wheel", "touchmove", "keydown"]) pane.addEventListener(ev, () => (handScrolledAt = performance.now()), { passive: true });

/** Marks the line being sung, and keeps it in view. */
function mark(text, at) {
	if (at === shown && text === shownIn) return;
	const first = shownIn !== text;
	shown = at;
	shownIn = text;
	const all = text.children;
	for (let i = 0; i < all.length; i++) {
		all[i].classList.toggle("is-now", i === at);
		all[i].classList.toggle("is-past", at >= 0 && i < at);
	}
	const line = all[at];
	if (!line || performance.now() - handScrolledAt < 4000) return;
	const top = line.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
	pane.scrollTo({ top: Math.max(0, top - pane.clientHeight * 0.35), behavior: first || reduced() ? "auto" : "smooth" });
}

function unmark(text) {
	box.classList.remove("is-following");
	if (text) for (const line of text.children) line.classList.remove("is-now", "is-past");
	shown = -2;
	shownIn = null;
}

/**
 * Has card `n`'s timed lyrics, if they're open, follow its song while the
 * player plays it (called as the player says where it is, and on drawing).
 */
export function followSong(n) {
	const text = box.querySelector(".lyrics__text--timed");
	const playing = !!text && !!n && n.id === nowPlaying.id && playingTime() >= 0;
	if (!playing) {
		cancelAnimationFrame(frame);
		frame = 0;
		return unmark(text);
	}
	box.classList.add("is-following");
	if (frame) return;
	const tick = () => {
		frame = 0;
		const cur = currentReaderNote();
		const t = box.querySelector(".lyrics__text--timed");
		if (!t || !cur || cur.id !== nowPlaying.id || playingTime() < 0) return unmark(t);
		// Hidden (another tab open, the pane tucked): wait for the player to say again.
		if (!t.offsetParent) return;
		mark(t, lineAt(timesOf.get(t) || [], playingTime()));
		if (!nowPlaying.paused) frame = requestAnimationFrame(tick);
	};
	tick();
}
