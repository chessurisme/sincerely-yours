// The address: reading it, changing it, and having it drawn. What each route
// shows is the router's (router.js), which hands its drawing over in initRoute;
// so the tabs, the Notepad and Settings can move about without needing it back.
import { focusedTab } from "../models/open-tabs.js";

export function parseHash() {
	const raw = location.hash.replace(/^#\/?/, "");
	const [path, qs] = raw.split("?");
	const params = new URLSearchParams(qs || "");
	return { path: path || "home", from: params.get("from") || "" };
}

let detour = () => false;
/** `fn(path)` is asked before every move; true when it has opened the place itself (strip.js). */
export function setDetour(fn) {
	detour = fn;
}

export function go(path, { from = "", replace = false } = {}) {
	if (detour(path)) return;
	const tab = focusedTab();
	const previous = parseHash().path;
	const previousTab = history.state?.syTab;
	const samePage = previous === path;
	const returnPath = previousTab === tab?.id ? (samePage ? history.state?.syFrom : previous) : "";
	const hash = path === "home" ? "" : `#/${path}${from ? `?from=${from}` : ""}`;
	if (replace) location.replace(location.pathname + location.search + hash);
	else location.hash = hash;
	if (tab) history.replaceState({ ...history.state, syTab: tab.id, syFrom: returnPath }, "");
}

/** The place an address of this app names, or null for a page that isn't the app. */
function placeOf(url) {
	const u = new URL(url || "about:blank", location.href);
	if (u.origin !== location.origin || u.pathname !== location.pathname) return null;
	return u.hash.replace(/^#\/?/, "").split("?")[0] || "home";
}

/**
 * Leaves this place for the one before it, and always leaves: a plain step
 * back does nothing at the app's first place, and only shows this place again
 * after an edit (card, Notepad, card). With nowhere to go back to: `fallback`.
 */
export function goBack(fallback = "home") {
	const here = parseHash().path;
	const nav = globalThis.navigation;
	if (nav?.entries && nav.currentEntry) {
		const places = nav.entries().map((e) => placeOf(e.url));
		const at = nav.currentEntry.index;
		let to = at - 1;
		while (to >= 0 && (places[to] === here || places[to] === "editor")) to--;
		if (to >= 0 && places[to] !== null) history.go(to - at);
		else go(fallback);
		return;
	}
	// No list of places in this browser: step back, and see that it did leave.
	if (history.length > 1) {
		history.back();
		setTimeout(() => parseHash().path === here && go(fallback), 400);
	} else go(fallback);
}

let draw = async () => {};
/** Draws the place the address names. Its options are the router's. */
export const renderRoute = (options) => draw(options);

// A switch of tabs draws its route at once, in the same frame as the tabs
// (strip.js): the hash's own event, a moment later, has nothing left to do.
let drawnUrl = "";
export function renderNow() {
	drawnUrl = location.href;
	return renderRoute();
}

/** Draws with `drawRoute` from now on, whenever the address changes. */
export function initRoute(drawRoute) {
	draw = drawRoute;
	window.addEventListener("hashchange", (e) => {
		const done = drawnUrl && e.newURL === drawnUrl;
		drawnUrl = "";
		if (!done) renderRoute();
	});
}
