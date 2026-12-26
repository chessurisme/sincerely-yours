// What this device has had Marker read (views/reader/pdf-text.js), for the
// Usage page. Datalab bills by the page: $4 for 1,000 pages, and every month
// starts with $10 free, so 2,500 pages. Datalab doesn't tell the app what's
// left, so this counts the pages this device sent this month. A PDF read
// again from the device's own copy costs nothing and isn't counted.
import { noted } from "../models/problems.js";
import { db } from "../models/db.js";

export const PRICE_PER_PAGE = 4 / 1000; // dollars
export const FREE_DOLLARS = 10; // a month
export const FREE_PAGES = Math.round(FREE_DOLLARS / PRICE_PER_PAGE);

const month = () => new Date().toISOString().slice(0, 7);
let counting = Promise.resolve();

/** This device's Marker reading this month: { month, pages, pdfs, dollars }. */
export async function markerUsage() {
	const u = (await db.getSetting("markerUsage").catch(() => null)) || {};
	const now = u.month === month();
	const pages = now ? u.pages || 0 : 0;
	return { month: month(), pages, pdfs: now ? u.pdfs || 0 : 0, dollars: pages * PRICE_PER_PAGE };
}

/** Counts `pages` pages Marker read, and `pdfs` PDFs (a big PDF's parts count as one, once it's done). */
export function countMarkerPages(pages, pdfs = 1) {
	// One count at a time: two parts finishing together would otherwise each add to the same old total.
	const run = counting.then(async () => {
		const u = await markerUsage();
		await db.setSetting("markerUsage", { month: u.month, pages: u.pages + Math.max(0, pages || 0), pdfs: u.pdfs + pdfs });
		window.dispatchEvent(new Event("sy-marker-usage"));
	});
	counting = run.catch(noted("The count of PDF pages read could not be saved", { part: "PDF" }));
	return run;
}
