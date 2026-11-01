// Numbers, dates, times and prices, written the way the app shows them.
import { time12 } from "./dates.js";

/** A product's price as the shop writes it ("$5", "€12.50"); "" without one. */
export function priceLabel(p) {
	if (!p || !Number.isFinite(p.price)) return "";
	const one = (v) => {
		try {
			return new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency || "USD", maximumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
		} catch (_) {
			return `${p.currency ? `${p.currency} ` : ""}${v}`;
		}
	};
	// A shop's product whose options cost different amounts: "₱60 – ₱80".
	return Number.isFinite(p.priceMax) && p.priceMax > p.price ? `${one(p.price)} – ${one(p.priceMax)}` : one(p.price);
}

/** A product's price before its discount, or "". */
export function originalPriceLabel(p) {
	return p && Number.isFinite(p.originalPrice) && p.originalPrice > p.price ? priceLabel({ currency: p.currency, price: p.originalPrice }) : "";
}

export const fullDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

/** "12 min read", at an unhurried 230 words a minute. */
export const readingTime = (words) => (words ? `${Math.max(1, Math.round(words / 230))} min read` : "—");

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const plural = (count, word) => `${compact.format(count)} ${word}${count === 1 ? "" : "s"}`;

export const cardText = (v) => (typeof v === "string" ? v.trim() : "");
export const cardStrings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()) : []);
export const cardCount = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

export const clock = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

export const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const clockTime = (iso) => {
	const d = new Date(iso);
	return time12(d.getHours(), d.getMinutes()).replace(" ", "");
};

/** "1,234 credits"; a number that isn't one (missing, NaN) shows as "? credits". */
export const credits = (n) =>
	Number.isFinite(Number(n)) && n !== null && n !== ""
		? `${Math.max(0, Math.round(n)).toLocaleString()} credit${Math.round(n) === 1 ? "" : "s"}`
		: "? credits";
