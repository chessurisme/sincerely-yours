// Telling a track's name from a button's or a time's words ("PLAY ALL",
// "Shuffle", "4:07"), which a page links to a video with too. Kept apart from
// ./music-markdown.js, which reads the page, so the reader's song list (and
// the app's first load) carries only this.

import { soloFile } from "./note.js";

/** The song's name and who it's by, for looking its lyrics up. */
export function songOf(n) {
	const a = n.article;
	const file = !a && soloFile(n);
	const title = n.title || (a && a.title) || (file ? file.name.replace(/\.[^.]+$/, "") : "");
	const artist = (a && a.music && typeof a.music.artist === "string" && a.music.artist) || "";
	return { title, artist };
}

export const CLOCK = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const CONTROLS = /^(?:play(?: all)?|shuffle(?: play)?|mix|save|share)$/i;

/** Whether a link's text is a button or a time rather than a track's name. */
export function isTrackJunk(title) {
	const t = String(title || "").trim();
	return !t || CLOCK.test(t) || CONTROLS.test(t);
}
