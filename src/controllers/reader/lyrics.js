// The Lyrics tab (views/reader/lyrics.js): a song's lyrics are looked up on
// LRCLIB the first time it opens without any, and kept in the note; when
// none are found, Search on Google opens a search for them, and Paste lyrics
// puts what was copied there into the note (Write them opens the sheet).
// LRCLIB's lyrics are kept timed too, when it has them, so they follow the
// song as it plays (like a music app's); a tapped line jumps the song there.
import { noted, report } from "../../models/problems.js";
import { nowPlaying } from "../../models/now-playing.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { isSongLink } from "../../models/note.js";
import { state } from "../../models/state.js";
import { findLyrics } from "../../services/lyrics.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { canSync, fillLyrics, followSong, lyricsStatus, shownTrack, songOf } from "../../views/reader/lyrics.js";
import { syncLyrics } from "../../views/reader/lyrics-sync.js";
import { refreshLyricsOf } from "../lyrics-refresh.js";
import { change, editLyrics } from "./extras.js";

const stillOpen = (id) => {
	const cur = currentReaderNote();
	return cur && cur.id === id ? cur : null;
};

/** Looks the open song's lyrics up on LRCLIB, once a session, when the note has none. */
export async function findLyricsFor(n) {
	if (n && isSongLink(n) && n.lyrics && n.lyricsFrom === "LRCLIB" && !n.lyricsSynced) return refreshLyricsOf(n);
	if (!n || !isSongLink(n) || n.lyrics || lyricsStatus.has(n.id)) return;
	if (state.offline) {
		lyricsStatus.set(n.id, "unreachable");
		return fillLyrics(n);
	}
	lyricsStatus.set(n.id, "finding");
	fillLyrics(n);
	const { title, artist } = songOf(n);
	let found;
	try {
		found = await findLyrics(title, artist);
	} catch (e) {
		report("The lyrics could not be looked up", e, { level: "warn", part: "Lyrics" });
		lyricsStatus.set(n.id, "unreachable");
		const cur = stillOpen(n.id);
		return cur && fillLyrics(cur);
	}
	const cur = stillOpen(n.id);
	// Closed (or another card opened) while looking: try again next time it opens.
	if (!cur) return lyricsStatus.delete(n.id);
	if (found && found.text && !cur.lyrics) {
		lyricsStatus.delete(n.id);
		await change((x) => ({ ...x, lyrics: found.text, lyricsFrom: "LRCLIB", ...(found.synced ? { lyricsSynced: found.synced } : {}) }));
		import("../lyrics-summary.js").then((m) => m.summarizeFromLyrics(n.id)).catch(noted("A song's summary could not be made", { part: "Lyrics" }));
		return;
	}
	lyricsStatus.set(n.id, found && found.instrumental ? "instrumental" : "none");
	fillLyrics(cur);
}

async function pasteLyrics() {
	let text = "";
	try {
		text = (await navigator.clipboard.readText()).replace(/\r\n/g, "\n").trim();
	} catch (_) {
		// The browser won't hand the clipboard over: the sheet, to paste into by hand.
		return editLyrics();
	}
	if (!text) return toast("Copy the lyrics first, then paste them here");
	await change(({ lyricsFrom: _from, lyricsSynced: _timed, ...rest }) => ({ ...rest, lyrics: text }));
	toast("Lyrics saved");
}

export function initReaderLyrics() {
	// The player says where the song is: the open lyrics follow it.
	document.addEventListener("music:time", () => followSong(currentReaderNote()));
	// An album song's lyrics button (views/reader/music.js): the song's lyrics, or back to the album's.
	document.addEventListener("lyrics:track", async (e) => (await import("./track-lyrics.js")).toggleTrack(e.detail.id, e.detail.track));
	$("#lyrics").addEventListener("click", async (e) => {
		const n = currentReaderNote();
		// A line of timed lyrics, while its song plays: the song goes there.
		const line = e.target.closest("[data-at]");
		if (line && n && n.id === nowPlaying.id && !String(getSelection() || "")) {
			document.dispatchEvent(new CustomEvent("music:seek", { detail: { id: n.id, seconds: Number(line.dataset.at) } }));
			return;
		}
		const btn = e.target.closest("[data-lyrics]");
		if (!btn || !n) return;
		const what = btn.dataset.lyrics;
		// An album song's lyrics are shown: its own buttons (./track-lyrics.js).
		if (shownTrack.has(n.id) && what !== "google") return (await import("./track-lyrics.js")).trackAction(what, n);
		if (what === "edit") editLyrics();
		else if (what === "sync" && canSync(n)) {
			syncLyrics(n, {
				canPlay: true,
				onSave: async (lrc) => {
					// The user's own timing: kept with the words, and never looked up again.
					await change((x) => ({ ...x, lyricsSynced: lrc }));
					toast("Timing saved");
				},
				onCancel: () => fillLyrics(currentReaderNote()),
			});
		}
		else if (what === "paste") pasteLyrics();
		else if (what === "google") window.open(btn.dataset.url, "_blank", "noopener,noreferrer");
		else if (what === "find") {
			lyricsStatus.delete(n.id);
			findLyricsFor(n);
		} else if (what === "copy") {
			try {
				await navigator.clipboard.writeText(n.lyrics || "");
				toast("Copied");
			} catch (e) {
				report("The lyrics could not be copied", e, { level: "warn", part: "Copy" });
				toast("Could not copy on this browser");
			}
		}
	});
}
