// The tabs over the app on a computer, in panes side by side, like a
// notebook's: each pane has its own row of tabs, and each tab is a place in
// the app (Home, Cards, a box, a canvas, an open card), kept as the route it
// shows. One pane is in focus: its tab is the route, drawn live. The others
// show their tab's card to read (or say where their place is), so many panes
// and tabs cost next to nothing. Plain data and rules, no DOM
// (views/strip.js draws the tabs, views/panes.js the panes out of focus,
// controllers/strip.js wires them).

/** No more than this many tabs in a pane: one more closes the one used longest ago. */
export const MAX_TABS = 12;
/** No more than this many panes side by side. */
export const MAX_PANES = 8;

/** Whether a route is a place a tab can hold. Settings and the editor slide over a tab instead. */
export function isTabPath(path) {
	return path === "home" || path === "cards" || path === "shelf" || path === "canvas" || /^(shelf|canvas|note)\/./.test(path);
}

let made = 0;
const newId = (p = "t") => `${p}${Date.now().toString(36)}${(made++).toString(36)}`;
const newTab = (path, usedAt = 0) => ({ id: newId("t"), path: isTabPath(path) ? path : "home", usedAt });
// `w`: the pane's share of the room, against the others' (dragging the line between two moves it).
const newPane = (tab, w = 1) => ({ id: newId("p"), list: [tab], active: tab.id, w });
const share = (w) => (Number.isFinite(Number(w)) && Number(w) > 0 ? Number(w) : 1);

/** Takes a pane out; its share goes to the neighbor on its left (the right, for the first). */
function dropPane(panes, id) {
	const at = panes.findIndex((p) => p.id === id);
	if (at < 0) return panes;
	const heir = panes[at > 0 ? at - 1 : at + 1];
	return panes.filter((p) => p.id !== id).map((p) => (heir && p.id === heir.id ? { ...p, w: share(p.w) + share(panes[at].w) } : p));
}

/** One pane with one tab on Home. */
export function startTabs(path = "home") {
	const pane = newPane(newTab(path));
	return { panes: [pane], focus: pane.id };
}

function readList(raw) {
	return Array.isArray(raw) ? raw.filter((t) => t && typeof t.id === "string" && typeof t.path === "string" && isTabPath(t.path)).slice(0, MAX_TABS).map((t) => ({ id: t.id, path: t.path, usedAt: Number(t.usedAt) || 0 })) : [];
}

/** The tabs as kept (or as kept before panes: one row), checked. Anything broken starts again. */
export function readTabs(saved) {
	const rawPanes = Array.isArray(saved?.panes) ? saved.panes : saved?.list ? [{ id: "p0", list: saved.list, active: saved.active }] : [];
	const panes = rawPanes
		.slice(0, MAX_PANES)
		.map((p) => ({ id: typeof p.id === "string" ? p.id : newId("p"), list: readList(p.list), active: p.active, w: share(p.w) }))
		.filter((p) => p.list.length)
		.map((p) => ({ ...p, active: p.list.some((t) => t.id === p.active) ? p.active : p.list[0].id }));
	if (!panes.length) return startTabs();
	return { panes, focus: panes.some((p) => p.id === saved.focus) ? saved.focus : panes[0].id };
}

export const focusPane = (tabs) => tabs.panes.find((p) => p.id === tabs.focus) || tabs.panes[0];
export const paneOf = (tabs, tabId) => tabs.panes.find((p) => p.list.some((t) => t.id === tabId)) || null;
export const tabIn = (pane) => pane.list.find((t) => t.id === pane.active) || pane.list[0];
/** The tab in front in the pane in focus: the route. */
export const activeTab = (tabs) => tabIn(focusPane(tabs));

const swapPane = (tabs, pane) => ({ ...tabs, panes: tabs.panes.map((p) => (p.id === pane.id ? pane : p)) });
const touch = (list, id, now) => list.map((t) => (t.id === id ? { ...t, usedAt: now } : t));

/** Brings a tab to the front of its pane, and puts its pane in focus. */
export function pickTab(tabs, id, now = Date.now()) {
	const pane = paneOf(tabs, id);
	if (!pane || (pane.active === id && tabs.focus === pane.id)) return tabs;
	return { ...swapPane(tabs, { ...pane, list: touch(pane.list, id, now), active: id }), focus: pane.id };
}

/** Puts a pane in focus (its tab in front becomes the route). */
export function focusOn(tabs, paneId) {
	return tabs.focus === paneId || !tabs.panes.some((p) => p.id === paneId) ? tabs : { ...tabs, focus: paneId };
}

/**
 * The route changed to `path`. In the pane in focus, a tab already there
 * comes to the front; otherwise the tab in front moves there, the way a link
 * opens in the same tab. Other panes stay as they are. Routes that aren't
 * places (settings, the editor) leave the tabs alone. Returns the same object
 * when nothing changed.
 */
export function followRoute(tabs, path, now = Date.now()) {
	if (!isTabPath(path)) return tabs;
	const pane = focusPane(tabs);
	const front = tabIn(pane);
	if (front.path === path) return tabs;
	const there = pane.list.find((t) => t.path === path);
	if (there) return pickTab(tabs, there.id, now);
	return swapPane(tabs, { ...pane, list: pane.list.map((t) => (t.id === front.id ? { ...t, path, usedAt: now } : t)) });
}

/** A new tab on `path` in a pane (the one in focus), just after `after` (its tab in front), in front and in focus. */
export function openTab(tabs, path = "home", now = Date.now(), { pane: paneId = tabs.focus, after = null } = {}) {
	const pane = tabs.panes.find((p) => p.id === paneId) || focusPane(tabs);
	const tab = newTab(path, now);
	let list = [...pane.list];
	list.splice(list.findIndex((t) => t.id === (after || pane.active)) + 1, 0, tab);
	// Too many: the one used longest ago goes (never the new one).
	if (list.length > MAX_TABS) {
		const oldest = list.filter((t) => t.id !== tab.id).reduce((a, b) => (b.usedAt < a.usedAt ? b : a));
		list = list.filter((t) => t.id !== oldest.id);
	}
	return { ...swapPane(tabs, { ...pane, list, active: tab.id }), focus: pane.id };
}

/** A copy of a tab, just after it in its pane, in front. */
export function duplicateTab(tabs, id, now = Date.now()) {
	const pane = paneOf(tabs, id);
	const tab = pane && pane.list.find((t) => t.id === id);
	return tab ? openTab(tabs, tab.path, now, { pane: pane.id, after: id }) : tabs;
}

/**
 * A new pane holding `path`, just right of pane `beside` (the one in focus),
 * taking half of that pane's room. The focus stays where it is. Unchanged
 * when there are already MAX_PANES.
 */
export function openPane(tabs, path, now = Date.now(), beside = tabs.focus) {
	if (tabs.panes.length >= MAX_PANES) return tabs;
	const at = Math.max(0, tabs.panes.findIndex((p) => p.id === beside));
	const half = share(tabs.panes[at].w) / 2;
	const panes = tabs.panes.map((p, i) => (i === at ? { ...p, w: half } : p));
	panes.splice(at + 1, 0, newPane(newTab(path, now), half));
	return { ...tabs, panes };
}

/** Each pane's share of the room, as fractions that add up to 1, and where each starts. */
export function paneSpans(tabs) {
	const total = tabs.panes.reduce((sum, p) => sum + share(p.w), 0);
	let x = 0;
	return tabs.panes.map((p) => {
		const f = share(p.w) / total;
		const span = { id: p.id, x, f };
		x += f;
		return span;
	});
}

/**
 * The line between pane `index` and the next moved: the left one now ends at
 * `x` (a fraction of the room). Each keeps at least `min` of it.
 */
export function resizeAt(tabs, index, x, min = 0.08) {
	const spans = paneSpans(tabs);
	const left = spans[index];
	const right = spans[index + 1];
	if (!left || !right) return tabs;
	const end = right.x + right.f;
	const at = Math.min(end - min, Math.max(left.x + min, x));
	const total = tabs.panes.reduce((sum, p) => sum + share(p.w), 0);
	return { ...tabs, panes: tabs.panes.map((p, i) => (i === index ? { ...p, w: (at - left.x) * total } : i === index + 1 ? { ...p, w: (end - at) * total } : p)) };
}

/** Every pane the same width again. */
export const evenPanes = (tabs) => ({ ...tabs, panes: tabs.panes.map((p) => ({ ...p, w: 1 })) });

/** Split right: a copy of a tab in a new pane right of its own. */
export function splitRight(tabs, id, now = Date.now()) {
	const pane = paneOf(tabs, id);
	const tab = pane && pane.list.find((t) => t.id === id);
	return tab ? openPane(tabs, tab.path, now, pane.id) : tabs;
}

/** Takes out a pane; its neighbor takes the focus if it had it. The last pane stays. */
export function closePane(tabs, paneId) {
	const at = tabs.panes.findIndex((p) => p.id === paneId);
	if (at < 0 || tabs.panes.length === 1) return tabs;
	const panes = dropPane(tabs.panes, paneId);
	return { panes, focus: tabs.focus === paneId ? panes[Math.min(at, panes.length - 1)].id : tabs.focus };
}

/**
 * Closes a tab. In its pane, the right-hand neighbor (or the left one at the
 * end) comes to the front. A pane left empty closes; the very last tab only
 * goes back to Home.
 */
export function closeTab(tabs, id) {
	const pane = paneOf(tabs, id);
	if (!pane) return tabs;
	if (pane.list.length === 1) {
		if (tabs.panes.length > 1) return closePane(tabs, pane.id);
		return { ...tabs, panes: [{ ...pane, list: [{ ...pane.list[0], path: "home" }] }] };
	}
	const at = pane.list.findIndex((t) => t.id === id);
	const list = pane.list.filter((t) => t.id !== id);
	return swapPane(tabs, { ...pane, list, active: pane.active === id ? list[Math.min(at, list.length - 1)].id : pane.active });
}

/** Closes every other tab in this tab's pane. */
export function closeOthers(tabs, id) {
	const pane = paneOf(tabs, id);
	return pane ? swapPane(tabs, { ...pane, list: pane.list.filter((t) => t.id === id), active: id }) : tabs;
}

/** Closes the tabs to the right of this one in its pane. */
export function closeRight(tabs, id) {
	const pane = paneOf(tabs, id);
	if (!pane) return tabs;
	const list = pane.list.slice(0, pane.list.findIndex((t) => t.id === id) + 1);
	return swapPane(tabs, { ...pane, list, active: list.some((t) => t.id === pane.active) ? pane.active : id });
}

/**
 * Moves a tab to `index` in pane `paneId` (its own or another): it comes to
 * the front there, and that pane takes the focus. A pane it leaves empty closes.
 */
export function moveTab(tabs, id, paneId, index) {
	const from = paneOf(tabs, id);
	const to = tabs.panes.find((p) => p.id === paneId);
	if (!from || !to) return tabs;
	const tab = from.list.find((t) => t.id === id);
	let panes = tabs.panes.map((p) => (p.id === from.id ? { ...p, list: p.list.filter((t) => t.id !== id) } : p));
	panes = panes.map((p) => {
		if (p.id !== to.id) return p;
		const list = [...p.list];
		list.splice(Math.max(0, Math.min(index, list.length)), 0, tab);
		return { ...p, list: list.slice(0, MAX_TABS), active: id };
	});
	for (const empty of panes.filter((p) => !p.list.length)) panes = dropPane(panes, empty.id);
	panes = panes.map((p) => (p.list.some((t) => t.id === p.active) ? p : { ...p, active: p.list[0].id }));
	return { panes, focus: to.id };
}

/**
 * A tab dropped on a pane's left or right side: it leaves its row and becomes
 * a new pane on that side, taking half of that pane's room, in focus. A pane
 * it leaves empty closes. Unchanged when the tab is alone in the pane it is
 * dropped on (it would only split from itself), or when there's no room for
 * another pane.
 */
export function splitTo(tabs, id, paneId, side = "right") {
	const from = paneOf(tabs, id);
	const to = tabs.panes.find((p) => p.id === paneId);
	if (!from || !to || (from.id === to.id && from.list.length === 1)) return tabs;
	if (from.list.length > 1 && tabs.panes.length >= MAX_PANES) return tabs;
	const tab = from.list.find((t) => t.id === id);
	const at = from.list.findIndex((t) => t.id === id);
	let panes = tabs.panes.map((p) => {
		if (p.id !== from.id) return p;
		const list = p.list.filter((t) => t.id !== id);
		return { ...p, list, active: p.active === id && list.length ? list[Math.min(at, list.length - 1)].id : p.active };
	});
	const half = share(to.w) / 2;
	const fresh = newPane(tab, half);
	const where = panes.findIndex((p) => p.id === to.id);
	panes = panes.map((p) => (p.id === to.id ? { ...p, w: half } : p));
	panes.splice(side === "left" ? where : where + 1, 0, fresh);
	if (from.list.length === 1) panes = dropPane(panes, from.id);
	return { panes, focus: fresh.id };
}

/** Tabs whose card, box or canvas is gone (deleted here or on another device) go back to Home. */
export function dropMissing(tabs, exists) {
	let changed = false;
	const panes = tabs.panes.map((p) => ({
		...p,
		list: p.list.map((t) => {
			if (exists(t.path)) return t;
			changed = true;
			return { ...t, path: "home" };
		}),
	}));
	return changed ? { ...tabs, panes } : tabs;
}
