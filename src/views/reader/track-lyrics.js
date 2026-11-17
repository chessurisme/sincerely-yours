// An album song's lyrics in the Lyrics tab (./lyrics.js), picked with the
// lyrics button after its name in the song list (./music.js). Loaded when an
// album opens, so the app's first load doesn't carry it.
import { currentReaderNote } from "../../models/reader-session.js";
import { lyricsSearchUrl } from "../../services/lyrics.js";
import { $ } from "../dom.js";
import { btns, button, lyricsStatus, say, shownTrack } from "./lyrics.js";

const box = $("#lyrics");

const tracksOf = (n) => (n && n.article && n.article.music && Array.isArray(n.article.music.tracks) ? n.article.music.tracks : []);
const kept = (t) => !!t && typeof t.lyrics === "string" && !!t.lyrics.trim();

/** Card `n`'s song shown in the Lyrics tab, as { at, track }, or null. */
export function trackOf(n) {
	if (!n || !shownTrack.has(n.id)) return null;
	const at = shownTrack.get(n.id);
	const track = tracksOf(n)[at];
	return track && typeof track.title === "string" ? { at, track } : null;
}

/** Where a song's lookup is kept in `lyricsStatus`. */
export const trackKey = (n, at) => `${n.id}#${at}`;

/**
 * The song's name, who it's by and its album, for looking its lyrics up. A song
 * read from a YouTube Music page doesn't say who it's by, and the album often
 * doesn't either: then whoever most of the album's other songs are by.
 */
export function trackSongOf(n, track) {
	const music = n.article.music;
	const named = (s) => (typeof s === "string" ? s.replace(/\s*-\s*Topic$/i, "").trim() : "");
	const count = new Map();
	for (const t of tracksOf(n)) if (named(t && t.artist)) count.set(named(t.artist), (count.get(named(t.artist)) || 0) + 1);
	const most = [...count].sort((a, b) => b[1] - a[1])[0];
	const album = named(n.article.title).replace(/^(?:album|ep|single)\s*[-–—:·•]\s*/i, "");
	return { title: track.title, artist: named(track.artist) || named(music.artist) || (most ? most[0] : ""), album };
}

/**
 * Puts a lyrics button beside each song (before its Play) (in rows ./music.js marked with
 * the song's place), lights the one shown, and marks the songs whose lyrics
 * are kept. A tap asks controllers/reader/track-lyrics.js for its lyrics.
 */
function markTracks(n) {
	const picked = trackOf(n);
	const list = tracksOf(n);
	for (const row of document.querySelectorAll(".music .tracks__row[data-track]")) {
		let b = row.querySelector(".tracks__lyrics");
		const at = Number(row.dataset.track);
		if (!b) {
			b = Object.assign(document.createElement("button"), { type: "button", className: "tracks__lyrics", title: "Lyrics" });
			b.setAttribute("aria-label", `Lyrics of ${(list[at] || {}).title || "this song"}`);
			b.innerHTML = '<svg class="icon icon--16" aria-hidden="true"><use href="#i-mic-vocal" /></svg>';
			b.addEventListener("click", () => document.dispatchEvent(new CustomEvent("lyrics:track", { detail: { id: n.id, track: at } })));
			row.querySelector(".tracks__side").prepend(b);
		}
		b.setAttribute("aria-pressed", String(!!picked && at === picked.at));
		b.classList.toggle("tracks__lyrics--kept", kept(list[at]));
	}
}

/** The album's part of the Lyrics tab: its buttons marked, and the picked song's lyrics drawn. */
export function fillAlbum(n) {
	const cur = currentReaderNote();
	// Another card opened while this loaded.
	if (!cur || cur.id !== n.id) return;
	markTracks(cur);
	const picked = trackOf(cur);
	if (picked) fillTrack(cur, picked);
	else if (shownTrack.has(cur.id)) shownTrack.delete(cur.id);
}

/** One song's lyrics, under its name; X goes back to the album's own. */
function fillTrack(n, { at, track }) {
	const head = document.createElement("div");
	head.className = "lyrics__track";
	const name = Object.assign(document.createElement("p"), { className: "lyrics__track-name", textContent: track.title });
	const back = Object.assign(document.createElement("button"), { type: "button", className: "lyrics__track-close", title: "Back to the album" });
	back.dataset.lyrics = "album";
	back.setAttribute("aria-label", "Back to the album");
	back.innerHTML = '<svg class="icon icon--16" aria-hidden="true"><use href="#i-x" /></svg>';
	head.append(name, back);
	if (kept(track)) {
		const parts = [head, Object.assign(document.createElement("p"), { className: "lyrics__text", textContent: track.lyrics })];
		if (track.lyricsFrom === "LRCLIB") {
			const from = document.createElement("p");
			from.className = "lyrics__from";
			from.innerHTML = 'Lyrics from <a href="https://lrclib.net" target="_blank" rel="noopener noreferrer">LRCLIB</a>';
			parts.push(from);
		}
		parts.push(btns(button("copy", "Copy", "copy"), button("edit", "Edit", "pencil")));
		return box.replaceChildren(...parts);
	}
	const status = lyricsStatus.get(trackKey(n, at));
	const song = trackSongOf(n, track);
	const google = Object.assign(button("google", "Search on Google", "search", true), { title: "Opens Google in a new tab: copy the lyrics there, then Paste lyrics here" });
	google.dataset.url = lyricsSearchUrl(song.title, song.artist, song.album);
	const paste = button("paste", "Paste lyrics", "clipboard");
	const write = button("edit", "Write them", "pencil");
	if (status === "finding") {
		const lines = document.createElement("div");
		lines.className = "lyrics__finding";
		lines.setAttribute("aria-hidden", "true");
		for (let i = 0; i < 6; i++) lines.append(document.createElement("span"));
		return box.replaceChildren(head, say("Looking for the lyrics…"), lines);
	}
	if (status === "instrumental") return box.replaceChildren(head, say("This one is an instrumental: it has no lyrics."), btns(write));
	if (status === "unreachable") return box.replaceChildren(head, say("The lyrics couldn't be looked up just now."), btns(button("find", "Try again", "refresh", true), google, paste));
	return box.replaceChildren(head, say("No lyrics found for this one. Search for them, copy them, then paste them here."), btns(google, paste, write));
}
