// The two currencies last picked for a smart table's number column, so the
// Number format list offers them first. Kept on this device only (localStorage).
const KEY = "sy-recent-currencies";
export const RECENT_CURRENCIES = 2;

/** A list with `code` first, each code once, two at most. */
export function withCurrency(list, code) {
	return [code, ...list.filter((c) => c !== code)].slice(0, RECENT_CURRENCIES);
}

/** The recent currency codes, newest first. */
export function recentCurrencies() {
	try {
		const list = JSON.parse(localStorage.getItem(KEY) || "[]");
		return Array.isArray(list) ? list.filter((c) => /^[A-Z]{3}$/.test(c)).slice(0, RECENT_CURRENCIES) : [];
	} catch (_) {
		return [];
	}
}

/** Remembers a currency just picked. */
export function rememberCurrency(code) {
	if (!/^[A-Z]{3}$/.test(code)) return;
	try {
		localStorage.setItem(KEY, JSON.stringify(withCurrency(recentCurrencies(), code)));
	} catch (_) {
		/* storage full or off: nothing is remembered */
	}
}
