// Settings > Usage: Drive storage, Firecrawl credits, Gemini summaries and Marker PDF reading.
import * as att from "../../models/attachments.js";
import { state } from "../../models/state.js";
import { DAILY } from "../../services/link-cards/summarize.js";
import { FREE_DOLLARS, FREE_PAGES, PRICE_PER_PAGE } from "../../services/marker-usage.js";
import { clockTime, credits } from "../../utils/format.js";
import { $ } from "../dom.js";

// ---- Drive storage ------------------------------------------------------------------
//
// While backup is on, the Usage page shows how full the Google account's Drive
// is, split into this app's hidden folder and everything else. Asked for at
// most once a minute, only while the page is open.

export const driveUsage = $("#drive-usage");

/** A usage card still waiting on its first numbers shows as a skeleton with a
 *  rainbow ring and `word` in place of the total; false shows it as normal. */
export function usageLoading(card, word) {
	card.classList.toggle("usage--loading", !!word);
	card.setAttribute("aria-busy", String(!!word));
	if (word) card.querySelector(".usage__total").textContent = word;
}

const bytes = (n) => att.sizeLabel(n) || "0 B";
const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" });

export function paintDriveUsage(usage) {
	const { limit, usage: used, app } = usage;
	const total = used == null ? app : Math.max(used, app);
	driveUsage.hidden = false;
	usageLoading(driveUsage, false);
	const pct = (v) => (limit ? Math.min(100, (v / limit) * 100) : 0);
	// Unlimited (some Workspace accounts): no bar to fill, just the figures.
	$("#drive-usage-bar").hidden = !limit;
	$("#drive-usage-app").style.width = `${Math.max(app ? 0.6 : 0, pct(app))}%`;
	$("#drive-usage-other").style.width = `${pct(Math.max(0, total - app))}%`;
	$("#drive-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct(total))));
	$("#drive-usage-bar").setAttribute("aria-valuetext", limit ? `${bytes(total)} of ${bytes(limit)} used` : `${bytes(total)} used`);
	$("#drive-usage-total").textContent = limit ? `${bytes(total)} of ${bytes(limit)}` : `${bytes(total)} used`;
	$("#drive-usage-app-text").textContent = `Sincerely Yours ${bytes(app)}`;
	$("#drive-usage-other-text").textContent = `Other files ${bytes(Math.max(0, total - app))}`;
	driveUsage.classList.toggle("usage--full", !!limit && total / limit > 0.9);
	const asOf = $("#drive-usage-asof");
	asOf.hidden = !state.offline || !usage.at;
	asOf.textContent = usage.at ? `As of ${shortDate(usage.at)}` : "";
}

// ---- Firecrawl credits --------------------------------------------------------------
//
// Link cards read with Firecrawl spend credits from one account that everyone
// using the app shares. The Usage page shows what's left, what this device
// spent this month, and the reserve that is never spent (api/firecrawl.js).

const fcUsage = $("#firecrawl-usage");

export function paintFirecrawlUsage(device, account, failed) {
	const note = $("#firecrawl-usage-note");
	const waiting = !account && !state.offline && !failed;
	fcUsage.hidden = false;
	usageLoading(fcUsage, waiting && "Tallying…");
	if (waiting) {
		note.textContent = "";
		return;
	}
	// No figures yet (offline, or Firecrawl didn't answer): the card still
	// shows, with "?" where the numbers go.
	const a = account || {};
	if (!account) {
		paintFirecrawlFigures(a, device);
		fcUsage.classList.remove("usage--full");
		note.textContent = !state.offline
			? "Firecrawl didn't answer just now. Open this page again to try once more."
			: "Firecrawl credits show here when you're online.";
		return;
	}
	paintFirecrawlFigures(a, device);
	const renews = a.periodEnd ? new Date(a.periodEnd).toLocaleDateString(undefined, { month: "long", day: "numeric" }) : "";
	fcUsage.classList.toggle("usage--full", !!a.off);
	const lines = [];
	if (a.off) lines.push(`Credits are down to the reserve, so new link cards use free sources only${renews ? ` until they renew on ${renews}` : ""}.`);
	else if (device.pausedUntil > Date.now()) lines.push(`Many cards were read just now, so Firecrawl is resting until ${clockTime(new Date(device.pausedUntil).toISOString())}. New cards use free sources meanwhile.`);
	else lines.push(`Firecrawl reads pages for new link cards and writes their summaries. Each card uses about 5 credits${renews ? `; credits renew on ${renews}` : ""}.`);
	lines.push(`${device.calls} of 20 Firecrawl cards used today on this device. Links saved before this feature never use it.`);
	lines.push("Your fair share: up to 25 Firecrawl cards and 150 summaries a day, counted on the server for everyone who uses the app.");
	if (state.offline && a.at) lines.push(`Credits as of ${shortDate(a.at)}.`);
	note.textContent = lines.join(" ");
}

/** The bar, total and legend; a figure that's missing reads "?". */
function paintFirecrawlFigures(a, device) {
	// A figure Firecrawl didn't send shows as "?" instead of NaN.
	const num = (v) => (v === null || v === "" || !Number.isFinite(Number(v)) ? NaN : Number(v));
	const remaining = num(a.remaining);
	const plan = num(a.plan);
	const reserve = num(a.reserve);
	const devCredits = num(device.credits) || 0;
	// Bonus credits can leave more than the plan's own; the bar is out of whichever is bigger.
	const known = Number.isFinite(remaining) && Number.isFinite(plan);
	const used = known ? Math.max(0, plan - remaining) : NaN;
	const size = known ? Math.max(1, used + remaining) : 1;
	const mine = known ? Math.min(used, devCredits) : 0;
	const pct = (v) => (Number.isFinite(v) ? Math.min(100, (v / size) * 100) : 0);
	$("#firecrawl-usage-device").style.width = `${Math.max(mine ? 0.6 : 0, pct(mine))}%`;
	$("#firecrawl-usage-other").style.width = `${pct(used - mine)}%`;
	$("#firecrawl-usage-reserve").style.width = `${known ? pct(Math.min(reserve, remaining)) : 0}%`;
	$("#firecrawl-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct(used))));
	$("#firecrawl-usage-bar").setAttribute("aria-valuetext", `${credits(remaining)} left`);
	$("#firecrawl-usage-total").textContent = `${credits(remaining)} left`;
	$("#firecrawl-usage-device-text").textContent = `This device ${credits(devCredits)} this month`;
	$("#firecrawl-usage-other-text").textContent = `Used ${credits(used)}`;
	// With bonus credits on top of the plan, nothing counts as used yet.
	$("#firecrawl-usage-other-text").parentElement.hidden = used === 0;
	$("#firecrawl-usage-reserve-text").textContent = `Reserve ${credits(reserve)}`;
}

// ---- Gemini summaries ---------------------------------------------------------------
//
// New link cards get their summary and tags from Gemini's free tier
// (api/summarize.js). Google doesn't say how much of it is left, so this
// counts what this device asked for: today, out of its daily limit, and
// this month.

const sumUsage = $("#summary-usage");

export function paintSummaryUsage(u) {
	const pct = Math.min(100, (u.calls / DAILY) * 100);
	$("#summary-usage-today").style.width = `${Math.max(u.calls ? 0.6 : 0, pct)}%`;
	$("#summary-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct)));
	$("#summary-usage-bar").setAttribute("aria-valuetext", `${u.calls} of ${DAILY} today`);
	$("#summary-usage-total").textContent = `${Math.max(0, DAILY - u.calls)} left today`;
	$("#summary-usage-today-text").textContent = `Today ${u.calls} of ${DAILY}`;
	$("#summary-usage-month-text").textContent = `This month ${u.cards} card${u.cards === 1 ? "" : "s"}`;
	const resting = u.pausedUntil > Date.now();
	sumUsage.classList.toggle("usage--full", resting || u.calls >= DAILY);
	$("#summary-usage-note").textContent = resting
		? `Gemini's free limit was reached, so it's resting until ${clockTime(new Date(u.pausedUntil).toISOString())}. New cards keep their full descriptions meanwhile.`
		: u.calls >= DAILY
		? "This device used today's summaries. New cards keep their full descriptions until tomorrow."
		: "Gemini writes an English summary and tags for each new link card, and a plot for books and films. When it can't, the card keeps its full description.";
}

// ---- Marker PDF reading -------------------------------------------------------------
//
// "Read as text" on a PDF has Datalab's Marker read it (api/marker.js), billed
// by the page: $4 for 1,000, with $10 free each month (2,500 pages). Datalab
// doesn't say what's left, so this shows what this device sent this month.

const mkUsage = $("#marker-usage");
const dollars = (v) => `$${v.toFixed(2)}`;

export function paintMarkerUsage(u) {
	const pct = Math.min(100, (u.pages / FREE_PAGES) * 100);
	$("#marker-usage-pages").style.width = `${Math.max(u.pages ? 0.6 : 0, pct)}%`;
	$("#marker-usage-bar").setAttribute("aria-valuenow", String(Math.round(pct)));
	$("#marker-usage-bar").setAttribute("aria-valuetext", `${dollars(u.dollars)} of ${dollars(FREE_DOLLARS)} free this month`);
	$("#marker-usage-total").textContent = `${dollars(Math.max(0, FREE_DOLLARS - u.dollars))} left`;
	$("#marker-usage-pages-text").textContent = `This month ${u.pages.toLocaleString()} of ${FREE_PAGES.toLocaleString()} pages`;
	$("#marker-usage-pdfs-text").textContent = `${u.pdfs} PDF${u.pdfs === 1 ? "" : "s"} · ${dollars(u.dollars)}`;
	const over = u.pages >= FREE_PAGES;
	mkUsage.classList.toggle("usage--full", over);
	$("#marker-usage-note").textContent = over
		? `This device has used this month's free $${FREE_DOLLARS} of Marker reading. More pages are charged at $${(PRICE_PER_PAGE * 1000).toFixed(0)} per 1,000 until the month turns.`
		: `Read as text on a PDF has Marker turn it into Markdown, scanned pages too. Datalab charges $${(PRICE_PER_PAGE * 1000).toFixed(0)} per 1,000 pages, with $${FREE_DOLLARS} free each month. A PDF read before opens from this device for free.`;
}

// ---- All your devices -------------------------------------------------------------
//
// The figures above are this device's; with backup on, every device puts its
// own in the backup (models/usage-share.js), and this line adds them up.

export function paintAllDevices(all) {
	const el = $("#usage-all-devices");
	el.hidden = all.devices < 2;
	if (all.devices < 2) return;
	el.textContent = `On all your ${all.devices} devices this month: ${all.summaries.toLocaleString()} summaries, ${all.markerPages.toLocaleString()} PDF pages read, ${credits(all.firecrawlCredits)} of Firecrawl.`;
}
