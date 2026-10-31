// Date helpers. All in the device's local time zone.

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function ordinal(n) {
	const s = ["th", "st", "nd", "rd"];
	const v = n % 100;
	return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// "2026-09-17" for grouping notes by local day.
export function dayKey(date = new Date()) {
	const d = date instanceof Date ? date : new Date(date);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

// "Thursday, September 17th" — name_of_day, month day_in_rank
export function dayLabel(dateOrKey) {
	const d = typeof dateOrKey === "string" ? new Date(dateOrKey + "T12:00:00") : dateOrKey;
	return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${ordinal(d.getDate())}`;
}

// "Oct 31", or "Oct 31, 2024" in another year: short enough for the editor's title bar.
export function dayChipLabel(date) {
	const label = `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
	return date.getFullYear() === new Date().getFullYear() ? label : `${label}, ${date.getFullYear()}`;
}

// "Sun Sep 20, 2026".
export function dayShortLabel(date) {
	return `${DAYS_SHORT[date.getDay()]} ${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

// 8:15 am
export function time12(hour, minute) {
	const h = hour % 12 === 0 ? 12 : hour % 12;
	const ampm = hour < 12 ? "am" : "pm";
	return `${h}:${String(minute).padStart(2, "0")} ${ampm}`;
}

// Label for a reminder based on its hour (24h).
export function timeOfDayLabel(hour) {
	if (hour < 5) return "Early morning";
	if (hour < 12) return "Morning";
	if (hour < 18) return "Afternoon";
	if (hour < 21) return "Evening";
	return "Late Evening";
}
