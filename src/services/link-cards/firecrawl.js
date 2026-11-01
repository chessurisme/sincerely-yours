// The app's side of /api/firecrawl, and the rules that keep its credits safe
// (the server has its own limits too):
//   - Only links saved after this device first ran it may use Firecrawl
//     (firecrawlSince); older links never do, so nothing old spends credits.
//   - One Firecrawl read at a time, at most DAILY a day on this device.
//   - Each note gets at most MAX_TRIES Firecrawl attempts, ever.
//   - When the server says credits are low or it's busy, Firecrawl rests
//     (pausedUntil) and cards use the free ways in the meantime.
// Credits spent here are counted per month for the Usage page.
import { db } from "../../models/db.js";
import { withRetries } from "./page.js";
import { shopLinkOf, shopShortLink } from "./shops.js";

const DAILY = 20;
export const MAX_TRIES = 2;

/** Firecrawl can't be used now (credits low, too many requests); the card should take a free way. */
export class FirecrawlUnavailable extends Error {
	constructor(reason, until) {
		super(reason === "low_credits" ? "Firecrawl credits are low" : "Firecrawl is busy");
		this.reason = reason;
		this.until = until || 0;
	}
}

let since = null;

/** When this device started using Firecrawl (set the first time it's asked). */
export async function firecrawlSince() {
	if (since) return since;
	since = await db.getSetting("firecrawlSince");
	if (!since) {
		since = new Date().toISOString();
		await db.setSetting("firecrawlSince", since);
	}
	return since;
}

/** Whether a note's link may use Firecrawl: saved since then, with tries left. */
export async function mayUseFirecrawl(note) {
	if (!note || (note.firecrawlTries || 0) >= MAX_TRIES) return false;
	return (note.updatedAt || note.createdAt || "") >= (await firecrawlSince());
}

const today = () => new Date().toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);

/** This device's Firecrawl use: { day, calls, month, credits, pausedUntil, reason }. */
export async function deviceUsage() {
	const u = (await db.getSetting("firecrawlUsage")) || {};
	return {
		day: u.day === today() ? u.day : today(),
		calls: u.day === today() ? u.calls || 0 : 0,
		month: u.month === month() ? u.month : month(),
		credits: u.month === month() ? u.credits || 0 : 0,
		pausedUntil: u.pausedUntil || 0,
		reason: u.reason || "",
	};
}

async function saveUsage(u) {
	await db.setSetting("firecrawlUsage", u);
	window.dispatchEvent(new Event("sy-firecrawl-usage"));
}

let chain = Promise.resolve();

/**
 * Reads a page with Firecrawl: { url, html, markdown, json, metadata }.
 * `json` names one of the server's schemas (api/_firecrawl-schemas.js).
 * Throws FirecrawlUnavailable when it can't be used now, or an Error with
 * `status` (404: no such page; 415: a site Firecrawl won't read).
 */
export function firecrawl(url, { formats = ["html"], json } = {}) {
	// No answer, or the server timing out: one more go before giving up.
	const run = chain.then(() =>
		withRetries(
			() => scrape(url, formats, json),
			(e) => !(e instanceof FirecrawlUnavailable) && (e.status === 0 || [408, 500, 502, 504].includes(e.status)),
			2,
		),
	);
	chain = run.catch(() => {});
	return run;
}

async function scrape(url, formats, json) {
	const u = await deviceUsage();
	if (u.pausedUntil > Date.now()) throw new FirecrawlUnavailable(u.reason, u.pausedUntil);
	if (u.calls >= DAILY) throw new FirecrawlUnavailable("daily_limit", Date.parse(`${today()}T23:59:59Z`));
	let res;
	try {
		res = await fetch("/api/firecrawl", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url, formats, json }),
		});
	} catch (_) {
		throw Object.assign(new Error("Could not reach Firecrawl"), { status: 0 });
	}
	const data = await res.json().catch(() => ({}));
	if (res.status === 409 || res.status === 429 || res.status === 503) {
		const until = res.status === 409 ? Date.parse(data.resetAt || "") || Date.now() + 86400000 : Date.now() + (data.retryAfter || 60) * 1000;
		await saveUsage({ ...u, pausedUntil: until, reason: data.error || "slow_down" });
		throw new FirecrawlUnavailable(data.error || "slow_down", until);
	}
	const credits = data.creditsUsed || 0;
	await saveUsage({ ...u, calls: u.calls + 1, credits: u.credits + credits, pausedUntil: 0, reason: "" });
	if (!res.ok) throw Object.assign(new Error(`Firecrawl answered ${res.status}`), { status: res.status, pageStatus: data.status });
	return data;
}

// ---- Cards already read, by address ----------------------------------------------
//
// The same link saved twice (or saved again after deleting it) reuses the
// card read the first time, for 30 days, instead of spending credits again.

const CACHE_DAYS = 30;
const CACHE_SIZE = 40;

/** The card read from this address with Firecrawl lately, or null. */
export async function cachedCard(url) {
	const cache = (await db.getSetting("firecrawlCards")) || {};
	const hit = cache[url];
	// A shop's link read as a webpage (its sign-in page) is read again, as a product.
	if (hit && hit.card.kind !== "product" && (shopLinkOf(url) || shopShortLink(url))) return null;
	return hit && Date.now() - hit.at < CACHE_DAYS * 86400000 ? hit.card : null;
}

export async function cacheCard(url, card) {
	const cache = (await db.getSetting("firecrawlCards")) || {};
	cache[url] = { at: Date.now(), card };
	const keep = Object.entries(cache)
		.filter(([, v]) => Date.now() - v.at < CACHE_DAYS * 86400000)
		.sort((a, b) => b[1].at - a[1].at)
		.slice(0, CACHE_SIZE);
	await db.setSetting("firecrawlCards", Object.fromEntries(keep));
}

/** The account's credits from the server: { remaining, plan, periodStart, periodEnd, reserve, off }. */
export async function accountUsage() {
	const res = await fetch("/api/firecrawl");
	if (!res.ok) throw new Error(`usage ${res.status}`);
	return res.json();
}
