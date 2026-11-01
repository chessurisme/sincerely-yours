// Fetching for link cards, shared by every kind of card: the error they
// throw, pages through the app's own server (/api/article, free), and
// JSON from public APIs that let a browser ask them directly.

export class ArticleError extends Error {
	constructor(message, permanent) {
		super(message);
		this.permanent = permanent; // true: the page isn't there; false: try again later (offline, server trouble)
	}
}

/**
 * A page (or feed) fetched by /api/article, as { url (after redirects), html,
 * contentType }. Throws ArticleError; `blocked` on it means the site turned
 * the server away (a bot check), not that the page is missing; `contentType`
 * says what a link that isn't a page is (a picture, a PDF).
 */
// A hiccup on the way (no answer, the server timing out or overloaded) is
// tried again a moment later, up to TRIES times in all, before it counts.
const TRIES = 3;
const RETRY_STATUS = [408, 500, 502, 503, 504];
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` again after a short wait while `again(error)` says the failure was a hiccup. */
export async function withRetries(fn, again, tries = TRIES) {
	for (let i = 1; ; i++) {
		try {
			return await fn(i);
		} catch (e) {
			if (i >= tries || !again(e) || (typeof navigator !== "undefined" && navigator.onLine === false)) throw e;
			await wait(600 * 2 ** i + Math.random() * 400);
		}
	}
}

export function fetchPage(url) {
	return withRetries(
		() => fetchPageOnce(url),
		(e) => e.transient,
	);
}

async function fetchPageOnce(url) {
	try {
		const res = await fetch("/api/article", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ url }),
		});
		if (!res.ok) {
			const info = await res.json().catch(() => ({}));
			// 400 / 404 / 415: no such page, or not a web page; anything else: try again later.
			const err = new ArticleError(`The page answered ${info.status || res.status}`, [400, 404, 413, 415].includes(res.status));
			err.blocked = info.status === 403 || info.status === 429;
			err.contentType = info.contentType || "";
			err.size = info.size || 0;
			// Where the link led before the page answered, when it got that far.
			err.url = typeof info.url === "string" ? info.url : "";
			// Our own server timing out or failing, not the page saying no.
			err.transient = RETRY_STATUS.includes(res.status) && !info.status;
			throw err;
		}
		return await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw Object.assign(new ArticleError("Could not reach the page", false), { transient: true });
	}
}

/** JSON from a public API (Open Library, Wikidata...). Throws ArticleError: permanent for 404. */
export async function getJSON(url, what, init) {
	let res;
	try {
		res = await fetch(url, init);
	} catch (_) {
		throw new ArticleError(`Could not reach ${what}`, false);
	}
	if (res.status === 404 || res.status === 410) throw new ArticleError(`${what} has no such entry`, true);
	if (!res.ok) throw new ArticleError(`${what} answered ${res.status}`, false);
	return res.json();
}
