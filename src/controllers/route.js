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
