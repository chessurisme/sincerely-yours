// The last few searches, for the search box to offer again. Kept on this
// device only (localStorage): what someone looked for is theirs alone.
const KEY = "sy-recent-searches";
export const RECENT_MAX = 8;

function read() {
	try {
		const list = JSON.parse(localStorage.getItem(KEY) || "[]");
		return Array.isArray(list) ? list.filter((q) => typeof q === "string" && q.trim()).slice(0, RECENT_MAX) : [];
	} catch (_) {
		return [];
	}
}

/** The recent searches, newest first. */
export const recentSearches = () => read();

/** Remembers a search (two letters at least; Same Space's are left out: they name a card by its ID). */
export function rememberSearch(q) {
	const text = (q || "").replace(/\s+/g, " ").trim();
	if (text.length < 2 || /(^|\s)space:/i.test(text)) return;
	const key = text.toLowerCase();
	// A longer search that grew out of the last one takes its place ("pie" then "pie apple").
	const list = read().filter((old) => old.toLowerCase() !== key && !key.startsWith(old.toLowerCase() + " "));
	try {
		localStorage.setItem(KEY, JSON.stringify([text, ...list].slice(0, RECENT_MAX)));
	} catch (_) {
		/* storage full or off: nothing is remembered */
	}
}

export function forgetSearch(q) {
	try {
		localStorage.setItem(KEY, JSON.stringify(read().filter((old) => old !== q)));
	} catch (_) {
		/* nothing to do */
	}
}

export function clearRecentSearches() {
	try {
		localStorage.removeItem(KEY);
	} catch (_) {
		/* nothing to do */
	}
}
