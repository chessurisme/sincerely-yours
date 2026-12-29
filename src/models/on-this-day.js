// "On this day": cards written on today's date in earlier years, newest year
// first, for the top of home.
import { shownCards } from "./private-cards.js";
import { dayKey } from "../utils/dates.js";
import { state } from "./state.js";

const MAX = 5;

/** [{ note, years }] where `years` is how many years ago it was written. */
export function onThisDay(today = new Date()) {
	const key = dayKey(today);
	const md = key.slice(5);
	const year = Number(key.slice(0, 4));
	return shownCards(state.notes)
		.filter((n) => typeof n.dayKey === "string" && n.dayKey.slice(5) === md && Number(n.dayKey.slice(0, 4)) < year)
		.sort((a, b) => (a.dayKey < b.dayKey ? 1 : -1))
		.slice(0, MAX)
		.map((note) => ({ note, years: year - Number(note.dayKey.slice(0, 4)) }));
}

/** The first line of a card's text that has words, without its marks ("" for none). */
export function firstLine(n) {
	return (
		(n.body || "")
			.split("\n")
			.map((l) => l.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/^[#>*\-\s\d.]+|\[[ xX]\]\s*/g, "").replace(/[*_~=+`]/g, "").trim())
			.find(Boolean) || ""
	);
}

/** A card's name in a short list: its title, or the start of its first line. */
export function shortName(n) {
	const first =
		(n.title || "").trim() ||
		(n.article && n.article.title) ||
		firstLine(n) ||
		// A card of only files is called by its first file.
		(n.attachments && n.attachments[0] && n.attachments[0].name) ||
		"A card";
	return first.length > 60 ? `${first.slice(0, 59)}…` : first;
}
