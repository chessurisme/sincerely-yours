import { noted, report } from "../models/problems.js";
import { saveNoteChange } from "../models/note-commands.js";
// Saved songs get their lyrics again from LRCLIB, timed, so they follow the
// song as it plays (views/reader/lyrics.js). In the background, one song at
// a time, while there's a connection: every saved song whose lyrics aren't
// timed yet, unless the user wrote or pasted them (those are left alone).
// A song LRCLIB has no timing for is asked about again after a week.
import { isSongLink } from "../models/note.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { findLyrics } from "../services/lyrics.js";
import { songOf } from "../models/music-tracks.js";
import { markDirty } from "./sync.js";

const TRIED_KEY = "sy:lyrics-tried";
const AGAIN_MS = 7 * 24 * 60 * 60 * 1000;
const GAP_MS = 1500; // between songs, to be kind to LRCLIB

let running = false;
const asked = new Set(); // this session, so a song isn't asked about twice

function tried() {
	try {
		const t = JSON.parse(localStorage.getItem(TRIED_KEY) || "{}");
		return t && typeof t === "object" ? t : {};
	} catch (_) {
		return {};
	}
}
function markTried(id) {
	const t = tried();
	t[id] = Date.now();
	// Only songs still saved are remembered.
	const ids = new Set(state.notes.map((n) => n.id));
	for (const k of Object.keys(t)) if (!ids.has(k)) delete t[k];
	try {
		localStorage.setItem(TRIED_KEY, JSON.stringify(t));
	} catch (_) {
		/* fine: it's asked about again next time */
	}
}

/** Whether a saved song's lyrics can be (re)loaded timed: none yet, or LRCLIB's untimed. */
export function wantsTimedLyrics(n) {
	return isSongLink(n) && !n.lyricsSynced && (!n.lyrics || n.lyricsFrom === "LRCLIB");
}

/** Saves found lyrics into a note (if it still wants them), and shows them if it's open. */
async function keep(id, found) {
	const cur = state.notes.find((x) => x.id === id);
	if (!cur || !wantsTimedLyrics(cur) || !found || !found.text) return;
	// Untimed again: only kept when the note had none.
	if (!found.synced && cur.lyrics) return;
	let updated = { ...cur, lyrics: found.text, lyricsFrom: "LRCLIB", ...(found.synced ? { lyricsSynced: found.synced } : {}), updatedAt: new Date().toISOString() };
	updated = await saveNoteChange(updated, { base: cur });
	markDirty();
	// The summary, written again from the lyrics when it was written without them.
	import("./lyrics-summary.js").then((m) => m.summarizeFromLyrics(id)).catch(noted("A song's summary could not be made", { part: "Lyrics" }));
	if (session.note && session.note.id === id) {
		session.note = updated;
		// The reader is open, so its code is already here.
		import("../views/reader/lyrics.js").then((m) => m.fillLyrics(updated));
	}
}

/** Loads one song's lyrics again from LRCLIB, timed where it has them. True once LRCLIB answered. */
export async function refreshLyricsOf(n) {
	if (!wantsTimedLyrics(n) || asked.has(n.id) || state.offline) return false;
	asked.add(n.id);
	let found;
	try {
		const { title, artist } = songOf(n);
		found = await findLyrics(title, artist);
	} catch (e) {
		report("The lyrics site could not be reached", e, { level: "warn", part: "Lyrics" });
		asked.delete(n.id); // LRCLIB couldn't be reached: another time
		return false;
	}
	markTried(n.id);
	await keep(n.id, found);
	return true;
}

/** Every saved song that wants its lyrics timed, one after another. */
export async function refreshSavedLyrics() {
	if (running || state.offline) return;
	running = true;
	try {
		const t = tried();
		const songs = state.notes.filter((n) => wantsTimedLyrics(n) && !asked.has(n.id) && !(Date.now() - (t[n.id] || 0) < AGAIN_MS));
		for (const n of songs) {
			if (state.offline) break;
			const cur = state.notes.find((x) => x.id === n.id);
			if (!cur || !wantsTimedLyrics(cur)) continue;
			const answered = await refreshLyricsOf(cur);
			if (!answered && !asked.has(n.id)) break; // LRCLIB is down: stop until next time
			await new Promise((r) => setTimeout(r, GAP_MS));
		}
	} finally {
		running = false;
	}
}

export function initLyricsRefresh() {
	// When the connection comes back (main.js starts it once the app has opened).
	window.addEventListener("sy-network", () => setTimeout(refreshSavedLyrics, 3000));
}
