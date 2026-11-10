// What the newer kinds of card show of their details: the line of facts
// under the title (an event's day and place, a home's rooms, a job's pay),
// a listing's price tag, how far off an event is, and what the reader can do
// with one (a calendar file, a map link). The details themselves are read
// from a page by structured-readers.js. No DOM here.

// ── The line of facts under a card's title ─────────────────────────────────

const money = (price, currency, max) => {
	if (price == null) return "";
	if (price === 0) return "Free";
	const one = (v) => {
		try {
			return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD", notation: v >= 100000 ? "compact" : "standard", maximumFractionDigits: v >= 100000 ? 1 : Number.isInteger(v) ? 0 : 2 }).format(v);
		} catch (_) {
			return `${currency ? `${currency} ` : ""}${v}`;
		}
	};
	return max != null ? `${one(price)}–${one(max)}` : one(price);
};

/** A listing's price as its tag says it: "₱25,000/mo", "₱8.5M". */
export function listingPrice(d) {
	const p = money(d.price, d.currency);
	return p && d.per ? `${p}/${d.per === "month" ? "mo" : d.per === "week" ? "wk" : d.per}` : p;
}

/** A job's pay: "₱60K–₱80K/month". */
export const jobPay = (d) => {
	const p = money(d.pay, d.currency, d.payMax);
	return p && d.per ? `${p}/${d.per}` : p;
};

const DAY = { weekday: "short", month: "short", day: "numeric" };
const TIME = { hour: "numeric", minute: "2-digit" };

/** When an event is: "Sat, Dec 20 · 7:00 PM – 10:00 PM" (a date alone when it gives no time). */
export function eventWhen(d, locale) {
	const start = new Date(d.start);
	if (isNaN(start)) return "";
	const timed = /T\d/.test(d.start);
	const day = start.toLocaleDateString(locale, start.getFullYear() === new Date().getFullYear() ? DAY : { ...DAY, year: "numeric" });
	if (!timed) return day;
	const end = d.end ? new Date(d.end) : null;
	const sameDay = end && !isNaN(end) && end.toDateString() === start.toDateString();
	return `${day} · ${start.toLocaleTimeString(locale, TIME)}${sameDay ? ` – ${end.toLocaleTimeString(locale, TIME)}` : ""}`;
}

/** How far off an event is: "In 12 days", "Today", "Was on Dec 20". */
export function eventCountdown(d, now = new Date()) {
	const start = new Date(d.start);
	if (isNaN(start)) return "";
	const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
	if (days === 0) return "Today";
	if (days === 1) return "Tomorrow";
	if (days > 1) return `In ${days} days`;
	return `Was on ${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

const count = (n, word) => (n == null ? "" : `${n} ${word}${n === 1 ? "" : "s"}`);
const stars = (r) => (r == null ? "" : `${Math.round(r * 10) / 10} ★`);

/**
 * The short facts of a card, in the order they read best, for the line
 * under its title (on the card and in the reader). `a`: the card (article).
 */
export function kindFacts(a) {
	const d = (a && a[a.type]) || null;
	if (!d || typeof d !== "object") return [];
	try {
		return factsOf(a, d).filter((x) => typeof x === "string" && x.trim());
	} catch (_) {
		// Details from a backup someone edited, missing a part: no line, not an error.
		return [];
	}
}

function factsOf(a, d) {
	return (
		a.type === "event"
			? [d.status === "cancelled" ? "Cancelled" : d.status === "postponed" ? "Postponed" : "", eventWhen(d), d.venue || (d.online ? "Online" : "")]
			: a.type === "place"
				? [stars(d.rating), d.priceRange, d.category.replace(/([a-z])([A-Z])/g, "$1 $2"), d.address]
				: a.type === "listing"
					? [count(d.beds, "bed"), count(d.baths, "bath"), d.floorArea != null ? `${d.floorArea} ${d.unit || ""}`.trim() : d.lotArea != null ? `${d.lotArea} ${d.unit || ""} lot`.trim() : ""]
					: a.type === "podcast"
						? [d.show && d.episode ? d.show : "", d.number != null ? `Episode ${d.number}` : "", d.length]
						: a.type === "app" || a.type === "game"
							? [d.developer, a.type === "game" ? (d.genres || [])[0] : d.category, money(d.price, d.currency), stars(d.rating)]
							: a.type === "course"
								? [d.provider, count(d.lessons, "lesson"), d.length, d.level]
								: a.type === "job"
									? [d.company, d.remote ? "Remote" : d.place, d.kind, jobPay(d)]
									: a.type === "paper"
										? [d.authors.length > 2 ? `${d.authors[0]} et al.` : d.authors.join(" & "), d.journal, d.year]
										: a.type === "design"
											? [d.tool, d.author]
											: []
	);
}

// ── What the reader can do with one ────────────────────────────────────────

/** Where a place (or an event's venue) is, as a link that opens the phone's maps. */
export function mapUrl(a) {
	const d = (a && (a.place || a.event)) || {};
	if (Number.isFinite(d.lat) && Number.isFinite(d.lng)) return `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`;
	const where = [a.type === "place" ? a.title : d.venue, d.address].filter(Boolean).join(", ");
	return where ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}` : "";
}

const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
const icsStamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * An event as a calendar file (.ics), made here: nothing is sent anywhere.
 * An event with no end lasts two hours; one with only a date lasts the day.
 * "" when its start can't be read.
 */
export function eventIcs(a, now = new Date()) {
	const d = (a && a.event) || {};
	const start = new Date(d.start);
	if (isNaN(start)) return "";
	const timed = /T\d/.test(d.start);
	const end = d.end && !isNaN(new Date(d.end)) ? new Date(d.end) : new Date(start.getTime() + (timed ? 2 * 3600000 : 86400000));
	const day = (x) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, "0")}${String(x.getDate()).padStart(2, "0")}`;
	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Sincerely Yours//EN",
		"BEGIN:VEVENT",
		`UID:${icsStamp(start)}-${Math.abs([...String(a.url || a.title)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7))}@sincerely-yours`,
		`DTSTAMP:${icsStamp(now)}`,
		timed ? `DTSTART:${icsStamp(start)}` : `DTSTART;VALUE=DATE:${day(start)}`,
		timed ? `DTEND:${icsStamp(end)}` : `DTEND;VALUE=DATE:${day(end)}`,
		`SUMMARY:${icsText(a.title)}`,
		[d.venue, d.address].filter(Boolean).length ? `LOCATION:${icsText([d.venue, d.address].filter(Boolean).join(", "))}` : "",
		a.url ? `URL:${a.url}` : "",
		d.status === "cancelled" ? "STATUS:CANCELLED" : "",
		"END:VEVENT",
		"END:VCALENDAR",
	]
		.filter(Boolean)
		.join("\r\n");
}
