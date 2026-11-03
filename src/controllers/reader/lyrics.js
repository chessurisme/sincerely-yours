// The Lyrics tab (views/reader/lyrics.js): a song's lyrics are looked up on
// LRCLIB the first time it opens without any, and kept in the note; when
// none are found, Search on Google opens a search for them, and Paste lyrics
// puts what was copied there into the note (Write them opens the sheet).
import { currentReaderNote } from "../../models/reader-session.js";
import { isSongLink } from "../../models/note.js";
import { state } from "../../models/state.js";
import { findLyrics } from "../../services/lyrics.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { fillLyrics, lyricsStatus, songOf } from "../../views/reader/lyrics.js";
import { change, editLyrics } from "./extras.js";

const stillOpen = (id) => {
	const cur = currentReaderNote();
	return cur && cur.id === id ? cur : null;
};

/** Looks the open song's lyrics up on LRCLIB, once a session, when the note has none. */
export async function findLyricsFor(n) {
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
	} catch (_) {
		lyricsStatus.set(n.id, "unreachable");
		const cur = stillOpen(n.id);
		return cur && fillLyrics(cur);
	}
	const cur = stillOpen(n.id);
	// Closed (or another card opened) while looking: try again next time it opens.
	if (!cur) return lyricsStatus.delete(n.id);
	if (found && found.text && !cur.lyrics) {
		lyricsStatus.delete(n.id);
		await change((x) => ({ ...x, lyrics: found.text, lyricsFrom: "LRCLIB" }));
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
	await change(({ lyricsFrom: _from, ...rest }) => ({ ...rest, lyrics: text }));
	toast("Lyrics saved");
}

export function initReaderLyrics() {
	$("#lyrics").addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-lyrics]");
		const n = currentReaderNote();
		if (!btn || !n) return;
		const what = btn.dataset.lyrics;
		if (what === "edit") editLyrics();
		else if (what === "paste") pasteLyrics();
		else if (what === "google") window.open(btn.dataset.url, "_blank", "noopener,noreferrer");
		else if (what === "find") {
			lyricsStatus.delete(n.id);
			findLyricsFor(n);
		} else if (what === "copy") {
			try {
				await navigator.clipboard.writeText(n.lyrics || "");
				toast("Copied");
			} catch (_) {
				toast("Could not copy on this browser");
			}
		}
	});
}
