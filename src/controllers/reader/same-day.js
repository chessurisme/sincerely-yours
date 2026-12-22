// The Same Day tab's taps (views/reader/same-day.js): a card opens, and See in
// Cards searches for the whole day there.
import { $ } from "../../views/dom.js";
import { openLinkedNote } from "../note-links.js";
import { go } from "../router.js";
import { searchHistory, showSearch } from "../search.js";

export function initReaderSameDay() {
	const pane = $("#pane-same-day");
	pane.addEventListener("click", (e) => {
		const day = e.target.closest("[data-open-day]")?.dataset.openDay;
		if (day) {
			go("cards");
			showSearch(`on:${day}`);
			searchHistory(`on:${day}`);
			return;
		}
		const tile = e.target.closest("[data-open-note]");
		if (tile) openLinkedNote(tile.dataset.openNote);
	});
	pane.addEventListener("keydown", (e) => {
		const tile = e.target.closest("[data-open-note]");
		if (!tile || (e.key !== "Enter" && e.key !== " ")) return;
		e.preventDefault();
		openLinkedNote(tile.dataset.openNote);
	});
}
