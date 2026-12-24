// An Index's music: whether it has some, playing it, and the row that lights.
import { indexNotes } from "../models/indexes.js";
import { nowPlaying } from "../models/now-playing.js";
import { isPlayable } from "../views/reader/music.js";
import { parseHash } from "./route.js";
import { detailEl, sprite } from "./index-parts.js";

export const hasMusic = (index) => indexNotes(index.id).some(isPlayable);
export const isScope = (index) => !!nowPlaying.id && nowPlaying.scope === index.id;
/** Plays an Index's songs, its sections' too, one after another; or stops them while they are on. */
export const playIndex = (index) => document.dispatchEvent(new CustomEvent("music:queue", { detail: { index: index.id } }));

/** The row of the song that is on lights, and its button says Stop. */
export function paintPlaying() {
	if (!parseHash().path.startsWith("index/")) return;
	for (const b of detailEl.querySelectorAll("[data-index-song]")) {
		const on = b.dataset.indexSong === nowPlaying.id;
		b.innerHTML = sprite(on ? "stop" : "play");
		b.setAttribute("aria-label", `${on ? "Stop" : "Play"} ${b.dataset.name}`);
		b.closest(".index-tree__row").classList.toggle("index-tree__row--playing", on);
	}
}
