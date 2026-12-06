// A date typed by hand in the Change Date sheet (views/components/datepicker.js),
// with a time at its end if there is one. The date is read as a smart table's
// date cell reads it (models/smart-table.js: readTypedDate).
import { readTypedDate } from "./smart-table.js";

/**
 * A typed date and time: the date as models/smart-table.js reads it, and a
 * time at its end if there is one ("3:30 pm", "15:30", "9pm"). Returns
 * { date: Date, time: [hours, minutes] | null } or null.
 */
export function readTypedDateTime(text, now = new Date()) {
	let words = String(text ?? "").trim();
	let time = null;
	const m = /(?:^|\s|,|\bat\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(words);
	// A lone number is a day ("Dec 25"), not a time: a time has minutes or am/pm.
	if (m && (m[2] || m[3])) {
		let hours = Number(m[1]);
		const minutes = Number(m[2] || 0);
		const half = (m[3] || "").toLowerCase().replace(/\./g, "");
		if (half === "pm" && hours < 12) hours += 12;
		if (half === "am" && hours === 12) hours = 0;
		if (hours < 24 && minutes < 60) {
			time = [hours, minutes];
			words = words.slice(0, m.index).replace(/[\s,]+(?:at)?\s*$/i, "").trim();
		}
	}
	if (!words && time) return { date: new Date(now.getFullYear(), now.getMonth(), now.getDate()), time };
	const iso = readTypedDate(words, now);
	if (!iso) return null;
	const [y, mo, d] = iso.split("-").map(Number);
	return { date: new Date(y, mo - 1, d), time };
}
