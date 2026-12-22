// "Bring back on…": a card that comes back to Home on a day the person picks.
// The day is kept on the card as `backOn` ("2026-12-26", a day where the
// person is, not a moment), so it syncs and backs up with it. No DOM, so it
// can be tested on its own.
import { dayKey } from "../utils/dates.js";

/** The day kept on a card, or "" when it isn't a real one. */
export function cleanBackOn(v) {
	if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
	const [y, m, d] = v.split("-").map(Number);
	return dayKey(new Date(y, m - 1, d)) === v ? v : "";
}

/** The cards whose day has come, the latest day first. They stay until they are put away. */
export function cardsBack(notes, now = new Date()) {
	const today = dayKey(now);
	return notes.filter((n) => n.backOn && n.backOn <= today).sort((a, b) => (a.backOn < b.backOn ? 1 : a.backOn > b.backOn ? -1 : 0));
}

/** The card with its day set, or taken off with "". */
export function withBackOn(note, day, now = new Date()) {
	const { backOn: _was, ...rest } = note;
	const on = cleanBackOn(day);
	return { ...rest, ...(on ? { backOn: on } : {}), updatedAt: now.toISOString() };
}

/** "Sat, Dec 26", with the year when it isn't this one. */
export function backLabel(day, now = new Date()) {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(y === now.getFullYear() ? {} : { year: "numeric" }) });
}

/** The days offered first: tomorrow, the next Saturday and a week from now, none of them twice. */
export function backChoices(now = new Date()) {
	const ahead = (days) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
	const choices = [
		{ label: "Tomorrow", day: ahead(1) },
		{ label: "Saturday", day: ahead((6 - now.getDay() + 7) % 7 || 7) },
		{ label: "In a week", day: ahead(7) },
	];
	return choices.filter((c, i) => choices.findIndex((x) => x.day === c.day) === i);
}

/** A typed day with no year that has gone by means the next one: "Jan 5", typed in December. */
export function nextTime(date, text, now = new Date()) {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const hasYear = /\d{4}|\d[/.-]\d{1,2}[/.-]\d/.test(text);
	if (date >= today || hasYear || /yesterday/i.test(text)) return date;
	return new Date(date.getFullYear() + 1, date.getMonth(), date.getDate());
}
