// The tabs over the app on a computer, in panes side by side, like a
// notebook's: each pane has its own row of tabs, and each tab is a place in
// the app (Home, Cards, a box, a canvas, an open card), kept as the route it
// shows. One pane is in focus: its tab sets the route. Pane views decide
// what can display beside it. Plain data and rules, no DOM
// (views/strip.js draws the tabs, views/panes.js the panes out of focus,
// controllers/strip.js wires them).

/** No more than this many tabs in a pane: one more closes the one used longest ago. */
export const MAX_TABS = 12;
/** No more than this many panes side by side. */
export const MAX_PANES = 8;

const SETTINGS_RE = /^(settings|profile|notifications|display|ai|data|usage|extensions|legal|privacy|terms|about|trash|recovery|developer)(\/.+)?$/;
/** Whether a route is one of the Settings pages (they share one tab). */
export const isSettingsPath = (path) => SETTINGS_RE.test(path);

/** Whether a route is a place a tab can hold. Only the editor slides over a tab instead. */
export function isTabPath(path) {
	return path === "home" || path === "cards" || path === "shelf" || path === "canvas" || /^(shelf|canvas|note)\/./.test(path) || isSettingsPath(path);
}

/** The colors a tab group can wear (names; views/strip.js and the CSS draw them). */
export const GROUP_COLORS = ["blue", "teal", "green", "yellow", "orange", "red", "pink", "purple", "gray"];

let made = 0;
const newId = (p = "t") => `${p}${Date.now().toString(36)}${(made++).toString(36)}`;
const newTab = (path, usedAt = 0) => ({ id: newId("t"), path: isTabPath(path) ? path : "home", usedAt });
/** Pinned tabs stay together at the start of their row (otherwise the order is kept). */
const settle = (list) => [...list.filter((t) => t.pinned), ...list.filter((t) => !t.pinned)];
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
	return { panes: [pane], focus: pane.id, groups: {} };
}

function readList(raw) {
	if (!Array.isArray(raw)) return [];
	const list = raw
		.filter((t) => t && typeof t.id === "string" && typeof t.path === "string" && isTabPath(t.path))
		.slice(0, MAX_TABS)
		.map((t) => {
			const tab = { id: t.id, path: t.path, usedAt: Number(t.usedAt) || 0 };
			if (t.pinned === true) tab.pinned = true;
			if (t.muted === true) tab.muted = true;
			if (typeof t.group === "string" && !t.pinned) tab.group = t.group;
			return tab;
		});
	return settle(list);
}

/** Group names and colors, checked; a group no tab belongs to is dropped. */
function readGroups(raw, panes) {
	const used = new Set(panes.flatMap((p) => p.list.map((t) => t.group).filter(Boolean)));
	const groups = {};
	for (const [id, g] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
		if (!used.has(id) || !g) continue;
		groups[id] = { name: typeof g.name === "string" ? g.name.slice(0, 40) : "", color: GROUP_COLORS.includes(g.color) ? g.color : "gray" };
	}
	// A tab pointing at a group that is gone belongs to none.
	for (const p of panes) p.list = p.list.map((t) => (t.group && !groups[t.group] ? (({ group, ...rest }) => rest)(t) : t));
	return groups;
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
	return { panes, focus: panes.some((p) => p.id === saved.focus) ? saved.focus : panes[0].id, groups: readGroups(saved?.groups, panes) };
}

export const focusPane = (tabs) => tabs.panes.find((p) => p.id === tabs.focus) || tabs.panes[0];
export const paneOf = (tabs, tabId) => tabs.panes.find((p) => p.list.some((t) => t.id === tabId)) || null;
export const frontPaneOf = (tabs, tabId) => tabs.panes.find((p) => p.active === tabId);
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
	if (isSettingsPath(path)) {
		// Settings has a tab of its own: opening it never takes over Home or Cards.
		const mate = isSettingsPath(front.path) ? front : pane.list.find((t) => isSettingsPath(t.path));
		if (!mate) return openTab(tabs, path, now);
		const moved = swapPane(tabs, { ...pane, list: pane.list.map((t) => (t.id === mate.id ? { ...t, path, usedAt: now } : t)) });
		return pickTab(moved, mate.id, now);
	}
	return swapPane(tabs, { ...pane, list: pane.list.map((t) => (t.id === front.id ? { ...t, path, usedAt: now } : t)) });
}

/** A new tab on `path` in a pane (the one in focus), just after `after` (its tab in front), in front and in focus. */
export function openTab(tabs, path = "home", now = Date.now(), { pane: paneId = tabs.focus, after = null } = {}) {
	const pane = tabs.panes.find((p) => p.id === paneId) || focusPane(tabs);
	const tab = newTab(path, now);
	let list = [...pane.list];
	list.splice(list.findIndex((t) => t.id === (after || pane.active)) + 1, 0, tab);
	list = settle(list);
	// Too many: the one used longest ago goes (never the new one, and a pinned tab only if all are pinned).
	if (list.length > MAX_TABS) {
		const others = list.filter((t) => t.id !== tab.id);
		const pool = others.filter((t) => !t.pinned);
		const oldest = (pool.length ? pool : others).reduce((a, b) => (b.usedAt < a.usedAt ? b : a));
		list = list.filter((t) => t.id !== oldest.id);
	}
	return pruneGroups({ ...swapPane(tabs, { ...pane, list, active: tab.id }), focus: pane.id });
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
	return pruneGroups(swapPane(tabs, { ...pane, list, active: pane.active === id ? list[Math.min(at, list.length - 1)].id : pane.active }));
}

/** Closes every other tab in this tab's pane. */
export function closeOthers(tabs, id) {
	const pane = paneOf(tabs, id);
	return pane ? pruneGroups(swapPane(tabs, { ...pane, list: pane.list.filter((t) => t.id === id || t.pinned), active: id })) : tabs;
}

/** Closes the tabs to the right of this one in its pane. */
export function closeRight(tabs, id) {
	const pane = paneOf(tabs, id);
	if (!pane) return tabs;
	const at = pane.list.findIndex((t) => t.id === id);
	const list = pane.list.filter((t, i) => i <= at || t.pinned);
	return pruneGroups(swapPane(tabs, { ...pane, list, active: list.some((t) => t.id === pane.active) ? pane.active : id }));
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
		return { ...p, list: settle(list).slice(0, MAX_TABS), active: id };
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

// ---- Pin, mute and groups (like a browser's tabs) ---------------------------

/** Drops groups no tab belongs to any more. */
function pruneGroups(tabs) {
	const used = new Set(tabs.panes.flatMap((p) => p.list.map((t) => t.group).filter(Boolean)));
	const groups = tabs.groups || {};
	if (Object.keys(groups).every((id) => used.has(id))) return tabs;
	return { ...tabs, groups: Object.fromEntries(Object.entries(groups).filter(([id]) => used.has(id))) };
}

const editTab = (tabs, id, change) => {
	const pane = paneOf(tabs, id);
	return pane ? swapPane(tabs, { ...pane, list: pane.list.map((t) => (t.id === id ? change(t) : t)) }) : tabs;
};
const without = (tab, key) => {
	const { [key]: _gone, ...rest } = tab;
	return rest;
};

/** Pins a tab (it goes to the start of its row, apart from any group) or lets it go. */
export function togglePin(tabs, id) {
	const pane = paneOf(tabs, id);
	const tab = pane && pane.list.find((t) => t.id === id);
	if (!tab) return tabs;
	const next = tab.pinned ? without(tab, "pinned") : { ...without(tab, "group"), pinned: true };
	const rest = pane.list.filter((t) => t.id !== id);
	const pinned = rest.filter((t) => t.pinned);
	// A pin joins the end of the pins; an unpinned tab sits right after the pins.
	const list = [...pinned, next, ...rest.filter((t) => !t.pinned)];
	return pruneGroups(swapPane(tabs, { ...pane, list }));
}

/** Mutes a tab: the music stops being heard while this tab is in front (controllers/strip.js). */
export const toggleMute = (tabs, id) => editTab(tabs, id, (t) => (t.muted ? without(t, "muted") : { ...t, muted: true }));

let groupsMade = 0;
/** A new group holding this tab, with the next color in turn. Returns the new tabs. */
export function groupNew(tabs, id, name = "") {
	const tab = paneOf(tabs, id)?.list.find((t) => t.id === id);
	if (!tab || tab.pinned) return tabs;
	const groups = tabs.groups || {};
	const gid = newId("g");
	const color = GROUP_COLORS[(Object.keys(groups).length + groupsMade++) % (GROUP_COLORS.length - 1)];
	const next = { ...tabs, groups: { ...groups, [gid]: { name, color } } };
	return pruneGroups(editTab(next, id, (t) => ({ ...t, group: gid })));
}

/** Puts a tab in an existing group, right after the group's last tab in its row (or where it is, when the group has none there). */
export function groupAdd(tabs, id, gid) {
	if (!tabs.groups?.[gid]) return tabs;
	const pane = paneOf(tabs, id);
	const tab = pane && pane.list.find((t) => t.id === id);
	if (!tab || tab.pinned) return tabs;
	const moved = { ...tab, group: gid };
	const rest = pane.list.filter((t) => t.id !== id);
	let at = -1;
	rest.forEach((t, i) => t.group === gid && (at = i));
	const list = [...rest];
	if (at < 0) list.splice(pane.list.findIndex((t) => t.id === id), 0, moved);
	else list.splice(at + 1, 0, moved);
	return pruneGroups(swapPane(tabs, { ...pane, list: settle(list) }));
}

/** Takes a tab out of its group. */
export const groupLeave = (tabs, id) => pruneGroups(editTab(tabs, id, (t) => without(t, "group")));

/** A group's name or color changed. */
export function groupEdit(tabs, gid, { name, color } = {}) {
	const g = tabs.groups?.[gid];
	if (!g) return tabs;
	return { ...tabs, groups: { ...tabs.groups, [gid]: { name: typeof name === "string" ? name.slice(0, 40) : g.name, color: GROUP_COLORS.includes(color) ? color : g.color } } };
}

/** Every tab leaves the group; the group goes. */
export const ungroup = (tabs, gid) => pruneGroups({ ...tabs, panes: tabs.panes.map((p) => ({ ...p, list: p.list.map((t) => (t.group === gid ? without(t, "group") : t)) })) });

/** Closes every tab in a group (a pane left empty closes; the last tab goes back to Home). */
export function closeGroup(tabs, gid) {
	let next = tabs;
	for (const p of tabs.panes) for (const t of p.list) if (t.group === gid) next = closeTab(next, t.id);
	return pruneGroups(next);
}
