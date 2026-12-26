// An album song's lyrics (views/reader/track-lyrics.js): picked with the
// lyrics button after its name, looked up on LRCLIB the first time, and kept
// with that song in the card (`article.music.tracks[i].lyrics`). Loaded on
// first use from ./lyrics.js.
import { noted, report } from "../../models/problems.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { findLyrics } from "../../services/lyrics.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { fillLyrics, lyricsStatus, shownTrack } from "../../views/reader/lyrics.js";
import { trackKey, trackOf, trackSongOf } from "../../views/reader/track-lyrics.js";
import { change } from "./extras.js";
import { showNotesPane } from "./show-notes-pane.js";

const stillOpen = (id) => {
	const cur = currentReaderNote();
	return cur && cur.id === id ? cur : null;
};

/** Card `x` with song `at` changed by `fn(track) -> track`. */
function withTrack(x, at, fn) {
	const tracks = x.article.music.tracks.map((t, i) => (i === at ? fn(t) : t));
	return { ...x, article: { ...x.article, music: { ...x.article.music, tracks } } };
}

/** Looks the shown song's lyrics up on LRCLIB, once a session, when it has none. */
async function findTrackLyrics(n) {
	const picked = trackOf(n);
	if (!picked || picked.track.lyrics) return;
	const { at } = picked;
	const key = trackKey(n, at);
	if (lyricsStatus.has(key)) return;
	if (state.offline) {
		lyricsStatus.set(key, "unreachable");
		return fillLyrics(n);
	}
	lyricsStatus.set(key, "finding");
	fillLyrics(n);
	const { title, artist, album } = trackSongOf(n, picked.track);
	let found;
	try {
		found = await findLyrics(title, artist, album);
	} catch (e) {
		report("The lyrics could not be looked up", e, { level: "warn", part: "Lyrics" });
		lyricsStatus.set(key, "unreachable");
		const cur = stillOpen(n.id);
		return cur && fillLyrics(cur);
	}
	const cur = stillOpen(n.id);
	// Closed (or another card opened) while looking: try again next time.
	if (!cur) return lyricsStatus.delete(key);
	const track = cur.article.music.tracks[at];
	if (found && found.text && track && !track.lyrics) {
		lyricsStatus.delete(key);
		await change((x) => withTrack(x, at, (t) => ({ ...t, lyrics: found.text, lyricsFrom: "LRCLIB" })));
		import("../lyrics-summary.js").then((m) => m.summarizeFromLyrics(n.id)).catch(noted("A song's summary could not be made", { part: "Lyrics" }));
		return;
	}
	lyricsStatus.set(key, found && found.instrumental ? "instrumental" : "none");
	fillLyrics(cur);
}

/** A song's lyrics button: its lyrics in the Lyrics tab; again, back to the album's. */
export function toggleTrack(id, at) {
	const n = stillOpen(id);
	if (!n) return;
	if (shownTrack.get(id) === at) shownTrack.delete(id);
	else shownTrack.set(id, at);
	showNotesPane("lyrics");
	fillLyrics(n);
	findTrackLyrics(n);
}

/** The sheet to write or paste the shown song's lyrics in. */
function editTrackLyrics({ at, track }) {
	const area = document.createElement("textarea");
	area.className = "name-input lyrics-input";
	area.rows = 12;
	area.placeholder = "Paste or write the lyrics";
	area.setAttribute("aria-label", `Lyrics of ${track.title}`);
	area.value = track.lyrics || "";
	showSheet({
		title: track.lyrics ? "Edit Lyrics" : "Add Lyrics",
		content: area,
		actions: [
			{
				label: "Save",
				style: "dark",
				onClick: async () => {
					const text = area.value.replace(/\s+$/, "");
					// Changed by hand, they're the user's own: no longer credited to LRCLIB.
					await change((x) => withTrack(x, at, ({ lyrics: old, lyricsFrom, ...rest }) => (text.trim() ? { ...rest, lyrics: text, ...(text === old && lyricsFrom ? { lyricsFrom } : {}) } : rest)));
					toast(text.trim() ? "Lyrics saved" : "Lyrics removed");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => area.focus(), 350);
}

/** A button in the Lyrics tab while a song's lyrics are shown (`what`: its `data-lyrics`). */
export async function trackAction(what, n) {
	const picked = trackOf(n);
	if (what === "album" || !picked) {
		shownTrack.delete(n.id);
		return fillLyrics(n);
	}
	if (what === "edit") return editTrackLyrics(picked);
	if (what === "find") {
		lyricsStatus.delete(trackKey(n, picked.at));
		return findTrackLyrics(n);
	}
	if (what === "copy") {
		try {
			await navigator.clipboard.writeText(picked.track.lyrics || "");
			toast("Copied");
		} catch (e) {
			report("The lyrics could not be copied", e, { level: "warn", part: "Copy" });
			toast("Could not copy on this browser");
		}
		return;
	}
	if (what === "paste") {
		let text = "";
		try {
			text = (await navigator.clipboard.readText()).replace(/\r\n/g, "\n").trim();
		} catch (_) {
			// The browser won't hand the clipboard over: the sheet, to paste into by hand.
			return editTrackLyrics(picked);
		}
		if (!text) return toast("Copy the lyrics first, then paste them here");
		await change((x) => withTrack(x, picked.at, ({ lyricsFrom: _from, ...rest }) => ({ ...rest, lyrics: text })));
		toast("Lyrics saved");
	}
}
