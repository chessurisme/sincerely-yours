// The tabs over the app on a computer, like a notebook's: each one is a place
// in the app (Home, Cards, a box, a canvas, an open card), kept as the route
// it shows. Only the tab in front has a page drawn; the others are just these
// small records, so many open tabs cost next to nothing. Plain data and rules,
// no DOM (views/strip.js draws them, controllers/strip.js wires them).

/** No more than this many: opening one more closes the one used longest ago. */
export const MAX_TABS = 12;

/** Whether a route is a place a tab can hold. Settings and the editor slide over a tab instead. */
export function isTabPath(path) {
	return path === "home" || path === "cards" || path === "shelf" || path === "canvas" || /^(shelf|canvas|note)\/./.test(path);
}

let made = 0;
const newId = () => `t${Date.now().toString(36)}${(made++).toString(36)}`;

/** One tab on Home, in front. */
export function startTabs(path = "home") {
	const tab = { id: newId(), path, usedAt: 0 };
	return { list: [tab], active: tab.id };
}

/** The tabs as kept, checked: anything broken starts again with one tab. */
export function readTabs(saved) {
	const list = Array.isArray(saved?.list) ? saved.list.filter((t) => t && typeof t.id === "string" && typeof t.path === "string" && isTabPath(t.path)).slice(0, MAX_TABS) : [];
	if (!list.length) return startTabs();
	const active = list.some((t) => t.id === saved.active) ? saved.active : list[0].id;
	return { list: list.map((t) => ({ id: t.id, path: t.path, usedAt: Number(t.usedAt) || 0 })), active };
}

export const activeTab = (tabs) => tabs.list.find((t) => t.id === tabs.active) || tabs.list[0];

/**
 * The route changed to `path`. A tab already on it comes to the front;
 * otherwise the tab in front moves there, the way a link opens in the same
 * tab. Routes that aren't places (settings, the editor) leave the tabs alone.
 * Returns the same object when nothing changed.
 */
export function followRoute(tabs, path, now = Date.now()) {
	if (!isTabPath(path)) return tabs;
	const front = activeTab(tabs);
	if (front.path === path) return tabs;
	const there = tabs.list.find((t) => t.path === path);
	if (there) return { list: tabs.list.map((t) => (t.id === there.id ? { ...t, usedAt: now } : t)), active: there.id };
	return { list: tabs.list.map((t) => (t.id === front.id ? { ...t, path, usedAt: now } : t)), active: front.id };
}

/** A new tab on `path`, just after the one in front, and brought to the front. */
export function openTab(tabs, path = "home", now = Date.now()) {
	const tab = { id: newId(), path: isTabPath(path) ? path : "home", usedAt: now };
	let list = [...tabs.list];
	const at = list.findIndex((t) => t.id === tabs.active);
	list.splice(at + 1, 0, tab);
	// Too many: the one used longest ago goes (never the new one).
	if (list.length > MAX_TABS) {
		const oldest = list.filter((t) => t.id !== tab.id).reduce((a, b) => (b.usedAt < a.usedAt ? b : a));
		list = list.filter((t) => t.id !== oldest.id);
	}
	return { list, active: tab.id };
}

/** Brings a tab to the front. */
export function pickTab(tabs, id, now = Date.now()) {
	if (!tabs.list.some((t) => t.id === id)) return tabs;
	return { list: tabs.list.map((t) => (t.id === id ? { ...t, usedAt: now } : t)), active: id };
}

/**
 * Closes a tab. The one in front closing hands the front to its right-hand
 * neighbor (or the left one at the end). The last tab can't close: it goes
 * back to Home instead.
 */
export function closeTab(tabs, id) {
	const at = tabs.list.findIndex((t) => t.id === id);
	if (at < 0) return tabs;
	if (tabs.list.length === 1) return { list: [{ ...tabs.list[0], path: "home" }], active: tabs.list[0].id };
	const list = tabs.list.filter((t) => t.id !== id);
	const active = tabs.active === id ? list[Math.min(at, list.length - 1)].id : tabs.active;
	return { list, active };
}

/** Moves a tab to sit at `index` among the others. */
export function moveTab(tabs, id, index) {
	const tab = tabs.list.find((t) => t.id === id);
	if (!tab) return tabs;
	const list = tabs.list.filter((t) => t.id !== id);
	list.splice(Math.max(0, Math.min(index, list.length)), 0, tab);
	return { ...tabs, list };
}

/** Tabs whose card, box or canvas is gone (deleted here or on another device) go back to Home. */
export function dropMissing(tabs, exists) {
	let changed = false;
	const list = tabs.list.map((t) => {
		if (exists(t.path)) return t;
		changed = true;
		return { ...t, path: "home" };
	});
	return changed ? { ...tabs, list } : tabs;
}
