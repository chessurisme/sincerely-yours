// The tabs across the top on a computer, in panes side by side (the rules
// are models/tabs.js; the drawing views/strip.js and views/panes.js). They
// follow the route (controllers/router.js calls followTabs). A tap brings a
// tab to the front of its pane and puts that pane in focus; a click on a pane
// does the same for its tab. × or a middle click closes a tab, + opens a new
// one, Ctrl or Cmd with a click opens a card or place in a new tab, and a tab
// can be dragged along its row, into another pane, or to a pane's side to
// split it (controllers/tab-drag.js). A right-click offers
// Pin, Mute, Refresh, Add to group, Split right, Duplicate and closing; a pinned
// tab is only its icon and keeps to the start of its row. Tab groups work like
// Edge's: a tab dropped on another makes one, a click on its chip folds its
// tabs away or opens them, a right-click opens its panel (name, color, new tab
// in group, ungroup, move to a new pane, close), and the chip drags the whole
// group (controllers/tab-drag.js). A muted tab silences the music
// player while it is in front. The line between two panes drags to
// share the room differently. Kept on this device only.
import { GROUP_COLORS, MAX_PANES, activeTab, collapseAll, evenPanes, groupPane, isFolded, paneSpans, resizeAt, closeGroup, closeOthers, closePane, closeRight, closeTab, dropMissing, duplicateTab, focusOn, followRoute, frontPaneOf, groupAdd, groupEdit, groupLeave, groupNew, isTabPath, openPane, openTab, paneOf, pickTab, readTabs, splitGroupTo, splitRight, tabIn, toggleCollapse, toggleMute, togglePin, ungroup } from "../models/tabs.js";
import { composer, parkedEdits } from "../models/composer-session.js";
import { readerPositions, session } from "../models/reader-session.js";
import { findBox } from "../models/shelf.js";
import { findIndex } from "../models/indexes.js";
import { nestedOpen } from "../models/nested-open.js";
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { toast } from "../views/components/sheet.js";
import { openGroupEditor } from "../views/group-editor.js";
import { panesEl } from "../views/panes.js";
import { app } from "../views/elements.js";
import { editor } from "../views/composer/elements.js";
import { keepCopyScroll, readerCopies, releaseHeld } from "../views/pane-copies.js";
import { reader } from "../views/reader/elements.js";
import { isDrawer } from "../views/side.js";
import { drawStrip, roomLeft, roomWidth, strip } from "../views/strip.js";
import { parkTabEdit, resumeTabEdit } from "./composer/composer.js";
import { go, parseHash, renderNow, renderRoute } from "./router.js";
import { renderThread } from "../views/thread/thread.js";
import { initTabDrag } from "./tab-drag.js";
import { initHistoryNav } from "./history-nav.js";

const KEY = "sy-tabs";
let tabs = null;
let started = false;
let muted = false;
let workspacePath;

export const focusedTab = () => tabs && activeTab(tabs);

export function focusTab(id) {
	if (tabs) set(pickTab(tabs, id));
}

export function tabBeside(tabId, path) {
	if (!tabs || isDrawer()) return false;
	const pane = frontPaneOf(tabs, tabId);
	return !!pane && pane.id !== tabs.focus && (!path || tabIn(pane).path === path);
}

function load() {
	try {
		return readTabs(JSON.parse(localStorage.getItem(KEY) || "null"));
	} catch (_) {
		return readTabs(null);
	}
}

function save() {
	try {
		localStorage.setItem(KEY, JSON.stringify(tabs));
	} catch (_) {
		/* private mode or full: the tabs only last this visit */
	}
}

/** Takes the new tabs, draws them, and makes the route the tab in focus. */
let stillTimer = 0;
/**
 * Between panes the reader takes over without its opening slide: the card is
 * already on screen, where the reader draws it (`panes-focusing`, styles/reader/reader.css).
 */
function keepStill() {
	const root = document.documentElement;
	root.classList.add("panes-focusing");
	clearTimeout(stillTimer);
	stillTimer = setTimeout(() => root.classList.remove("panes-focusing"), 500);
}

/** Puts a pane in focus. */
function focusPane(id) {
	set(focusOn(tabs, id));
}

function set(next, { route = true } = {}) {
	const before = tabs && activeTab(tabs);
	const after = activeTab(next);
	const path = parseHash().path;
	const switching = route && before && before.id !== after.id;
	const resume = switching && parkedEdits.has(after.id);
	if (route && composer.tabId && (resume || !frontPaneOf(next, composer.tabId) || (switching && isDrawer()))) {
		if (!parkTabEdit(composer.tabId)) return;
	}
	if (next !== tabs) {
		tabs = next;
		save();
		for (const id of parkedEdits.keys()) if (!paneOf(tabs, id)) parkedEdits.delete(id);
		for (const id of readerPositions.keys()) if (!paneOf(tabs, id)) readerPositions.delete(id);
		for (const id of readerCopies.keys()) if (!paneOf(tabs, id)) readerCopies.delete(id);
	}
	if (resume) resumeTabEdit(after.id, after.path);
	const previousWorkspace = workspacePath;
	const front = route ? (composer.tabId === after.id ? "editor" : after.path) : path;
	// To a pane already on screen: nothing slides, and what it shows stays until the live one is ready.
	const across = switching && !isDrawer() && tabs.panes.length > 1;
	if (across) {
		keepStill();
		keepCopyScroll(after.id);
		if (front.startsWith("note/") && session.tabId !== after.id && frontPaneOf(tabs, session.tabId)) document.dispatchEvent(new CustomEvent("sy-reader-leaving"));
	}
	workspacePath = drawStrip(tabs, front, { hold: across && front.startsWith("note/") });
	// A muted tab silences the music while it is the one in front.
	const silent = !!after.muted;
	if (silent !== muted) {
		muted = silent;
		document.dispatchEvent(new CustomEvent("music:mute", { detail: { muted } }));
	}
	if (!route) return workspacePath;
	if (parseHash().path !== front) {
		go(front);
		if (switching) renderNow().finally(releaseHeld);
	} else if (switching || previousWorkspace !== workspacePath) {
		if (switching) go(front);
		renderNow().finally(releaseHeld);
	}
}

/** Browser history carries the tab that owned the route when it was opened. */
export function restoreHistoryTab(id, path) {
	if (!id) return true;
	if (!tabs) tabs = load();
	if (!paneOf(tabs, id)) return true;
	const next = pickTab(tabs, id);
	const resume = path === "editor" && composer.tabId !== id && parkedEdits.has(id);
	if (composer.tabId && (resume || !frontPaneOf(next, composer.tabId) || (next !== tabs && isDrawer()))) {
		if (!parkTabEdit(composer.tabId)) return false;
	}
	if (next !== tabs) set(next, { route: false });
	if (resume) resumeTabEdit(id, activeTab(next).path);
	return true;
}

/** A place that still exists: a deleted card or box leaves its tab on Home. */
function exists(path) {
	if (path.startsWith("note/") || path.startsWith("canvas/")) return state.notes.some((n) => n.id === path.slice(path.indexOf("/") + 1));
	if (path.startsWith("shelf/")) return !!findBox(path.slice(6));
	if (path.startsWith("index/")) return !!findIndex(path.slice(6));
	return true;
}

/** The route changed: the pane in focus follows it (or a tab already there comes forward). */
export function followTabs(path) {
	if (!tabs) tabs = load();
	if (!started) {
		// The app just opened: the tabs kept from last time stay as they were, and
		// the place it opened on gets a tab of its own if the pane in focus has none.
		started = true;
		let next = dropMissing(tabs, exists);
		if (isTabPath(path) && activeTab(next).path !== path) {
			const there = next.panes.find((p) => p.id === next.focus).list.find((t) => t.path === path);
			next = there ? pickTab(next, there.id) : openTab(next, path);
		}
		return set(next, { route: false });
	}
	return set(followRoute(tabs, path), { route: false });
}

/** Opens `path` in a new tab of the pane in focus. */
export function openInNewTab(path) {
	set(openTab(tabs, path));
}

/**
 * A card reached from another card (its card, its notes) opens beside it, so
 * the one read stays: in a split (the default) or a new tab, as Display says.
 * A phone has no tabs; with every pane taken it goes to a new tab.
 */
export function openCardBeside(id) {
	const path = `note/${id}`;
	if (isDrawer()) go(path);
	else if (nestedOpen() === "split" && tabs.panes.length < MAX_PANES) openInSplit(path);
	else openInNewTab(path);
}

/** Opens `path` in a new pane on the right, to read beside the one in focus (a phone just opens it). */
export function openInSplit(path) {
	if (isDrawer()) return go(path);
	if (tabs.panes.length >= MAX_PANES) return toast(`Up to ${MAX_PANES} panes side by side. Close one first`);
	set(openPane(tabs, path));
}

/** Redraws a tab's place from scratch: Cards and Home redraw their cards, any page is drawn again. */
function refreshTab(id) {
	set(pickTab(tabs, id));
	const path = activeTab(tabs).path;
	if (path === "home" || path === "cards") renderThread();
	renderRoute({ refresh: true });
	toast("Refreshed");
}

/** The panel on a group's chip, under it (or at a right-click). */
function groupMenu(gid, at) {
	const group = tabs.groups?.[gid];
	const pane = groupPane(tabs, gid);
	if (!group || !pane) return;
	const members = pane.list.filter((t) => t.group === gid);
	const ids = Object.keys(tabs.groups);
	const allFolded = ids.every((id) => tabs.groups[id].collapsed);
	const whole = members.length === pane.list.length;
	const full = !whole && tabs.panes.length >= MAX_PANES;
	const chipAt = () => strip.querySelector(`.strip__group[data-group-id="${CSS.escape(gid)}"]`);
	openGroupEditor({
		at,
		group,
		colors: GROUP_COLORS,
		rows: [
			{ id: "new", label: "New tab in group", icon: "plus" },
			{ id: "fold", label: group.collapsed ? "Open group" : "Fold group", icon: "fold-horizontal" },
			...(ids.length > 1 ? [{ id: "fold-all", label: allFolded ? "Open all groups" : "Fold all groups", icon: "fold-horizontal" }] : []),
			{ id: "ungroup", label: "Ungroup", icon: "ungroup" },
			{ id: "pane", label: "Move group to new pane", icon: "columns-2", disabled: whole || full, title: whole ? "It is the whole pane already" : full ? `Up to ${MAX_PANES} panes` : "" },
			"-",
			{ id: "close", label: "Close group", icon: "circle-x", danger: true },
		],
		onName: (name) => set(groupEdit(tabs, gid, { name }), { route: false }),
		onColor: (color) => set(groupEdit(tabs, gid, { color }), { route: false }),
		onClose: () => chipAt()?.focus({ preventScroll: true }),
		onPick: (what) => {
			const last = groupPane(tabs, gid)?.list.filter((t) => t.group === gid).at(-1);
			if (what === "new" && last) set(openTab(tabs, "home", Date.now(), { pane: groupPane(tabs, gid).id, after: last.id, group: gid }));
			else if (what === "fold") set(toggleCollapse(tabs, gid));
			else if (what === "fold-all") set(collapseAll(tabs));
			else if (what === "ungroup") set(ungroup(tabs, gid), { route: false });
			else if (what === "pane") set(splitGroupTo(tabs, gid, groupPane(tabs, gid).id, "right"));
			else if (what === "close") set(closeGroup(tabs, gid));
		},
	});
}

/** Under a group's chip, as Edge opens it. */
function underChip(gid) {
	const chip = strip.querySelector(`.strip__group[data-group-id="${CSS.escape(gid)}"]`);
	const r = chip?.getBoundingClientRect();
	return r ? { x: r.left, y: r.bottom + 4 } : { x: 300, y: 48 };
}

function tabMenu(tabEl, at) {
	const id = tabEl.dataset.tabId;
	const pane = paneOf(tabs, id);
	if (!pane) return;
	const tab = pane.list.find((t) => t.id === id);
	const last = pane.list[pane.list.length - 1].id === id;
	const groups = Object.entries(tabs.groups || {});
	const groupItems = [{ id: "group:new", label: "New group" }];
	for (const [gid, g] of groups) if (tab.group !== gid) groupItems.push({ id: `group:${gid}`, label: g.name || "Unnamed group" });
	if (groups.length) groupItems.push("-", { id: "group:fold-all", label: groups.every(([, g]) => g.collapsed) ? "Open all groups" : "Fold all groups" });
	if (tab.group) groupItems.push("-", { id: "group:leave", label: "Remove from group" });
	const items = [
		{ id: "pin", label: tab.pinned ? "Unpin tab" : "Pin tab", key: "P" },
		{ id: "mute", label: tab.muted ? "Unmute tab" : "Mute tab", key: "M" },
		{ id: "refresh", label: "Refresh", key: "F" },
		{ id: "group", label: "Add to group", sub: groupItems, disabled: !!tab.pinned, title: tab.pinned ? "Unpin it first" : "" },
		"-",
		{ id: "split", label: "Split right", key: "V", disabled: tabs.panes.length >= MAX_PANES, title: tabs.panes.length >= MAX_PANES ? `Up to ${MAX_PANES} panes` : "" },
		{ id: "duplicate", label: "Duplicate", key: "U" },
		"-",
		{ id: "close", label: "Close", key: "W" },
		{ id: "others", label: "Close others", key: "O", disabled: pane.list.length === 1 },
		{ id: "right", label: "Close tabs to the right", key: "R", disabled: last },
	];
	if (tabs.panes.length > 1) items.push({ id: "pane", label: "Close this pane", key: "X" });
	openPopMenu({
		items,
		at,
		label: "Tab",
		onPick: (what) => {
			if (what === "pin") set(togglePin(tabs, id), { route: false });
			if (what === "mute") set(toggleMute(tabs, id), { route: false });
			if (what === "refresh") refreshTab(id);
			if (what === "group:new") {
				// Like Edge: the group is made at once, and its panel opens to name it.
				set(groupNew(tabs, id), { route: false });
				const gid = paneOf(tabs, id)?.list.find((t) => t.id === id)?.group;
				if (gid) requestAnimationFrame(() => groupMenu(gid, underChip(gid)));
			}
			if (what === "group:leave") set(groupLeave(tabs, id), { route: false });
			if (what === "group:fold-all") set(collapseAll(tabs));
			if (what.startsWith("group:") && !["group:new", "group:leave", "group:fold-all"].includes(what)) set(groupAdd(tabs, id, what.slice(6)), { route: false });
			if (what === "split") set(splitRight(tabs, id));
			if (what === "duplicate") set(duplicateTab(tabs, id));
			if (what === "close") set(closeTab(tabs, id));
			if (what === "others") set(closeOthers(tabs, id));
			if (what === "right") set(closeRight(tabs, id));
			if (what === "pane") set(closePane(tabs, pane.id));
		},
	});
}

/** Where a click on a card or a link to a place would go, if anywhere. */
function placeAt(target) {
	const tile = target.closest(".tile[data-id], .box__card[data-id], [data-card-row]");
	if (tile) return `note/${tile.dataset.id || tile.dataset.cardRow}`;
	const nav = target.closest("[data-nav]");
	return nav && isTabPath(nav.dataset.nav) ? nav.dataset.nav : "";
}

export function initStrip() {
	// A mounted reader or editor can stay in the pane beside the focused one.
	// Interacting with it gives its own tab focus before the control handles the event.
	for (const [surface, owner] of [[editor, composer], [reader, session], [document.getElementById("viewer"), session]]) {
		const activate = () => {
			if (!tabs || isDrawer()) return;
			const pane = frontPaneOf(tabs, owner.tabId);
			if (pane && pane.id !== tabs.focus) set(focusOn(tabs, pane.id));
		};
		surface.addEventListener("pointerdown", activate, true);
		surface.addEventListener("focusin", activate);
	}
	strip.addEventListener("click", (e) => {
		const add = e.target.closest("[data-tab-new]");
		if (add) return set(openTab(tabs, "home", Date.now(), { pane: add.closest(".strip__pane").dataset.paneId, after: "end" }));
		// A click on a group's chip folds its tabs away, or opens them again.
		const chip = e.target.closest(".strip__group");
		if (chip) return set(toggleCollapse(tabs, chip.dataset.groupId));
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		if (e.target.closest("[data-tab-close]")) set(closeTab(tabs, tab.dataset.tabId));
		else set(pickTab(tabs, tab.dataset.tabId));
	});
	strip.addEventListener("contextmenu", (e) => {
		const chip = e.target.closest(".strip__group");
		if (chip) {
			e.preventDefault();
			return groupMenu(chip.dataset.groupId, { x: e.clientX, y: e.clientY });
		}
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		e.preventDefault();
		tabMenu(tab, { x: e.clientX, y: e.clientY });
	});
	// A middle click closes a tab, as in a browser.
	strip.addEventListener("auxclick", (e) => {
		const tab = e.button === 1 && e.target.closest(".strip__tab:not(.strip__tab--pinned)");
		if (tab) {
			e.preventDefault();
			set(closeTab(tabs, tab.dataset.tabId));
		}
	});
	strip.addEventListener("mousedown", (e) => {
		if (e.button === 1 && e.target.closest(".strip__tab")) e.preventDefault(); // no scroll mode
	});
	// The arrow keys move along a pane's tabs; Delete closes one; the menu key opens its menu.
	strip.addEventListener("keydown", (e) => {
		const chip = e.target.closest(".strip__group");
		if (chip && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) {
			e.preventDefault();
			return groupMenu(chip.dataset.groupId, underChip(chip.dataset.groupId));
		}
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		const pane = paneOf(tabs, tab.dataset.tabId);
		// Tabs folded away in a group are skipped.
		const shown = pane.list.filter((t) => !isFolded(tabs, t));
		const at = shown.findIndex((t) => t.id === tab.dataset.tabId);
		if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			const next = shown[(at + (e.key === "ArrowRight" ? 1 : -1) + shown.length) % shown.length];
			set(pickTab(tabs, next.id));
			strip.querySelector(`[data-tab-id="${CSS.escape(next.id)}"] .strip__pick`)?.focus();
		} else if (e.key === "Delete" && !tab.classList.contains("strip__tab--pinned")) set(closeTab(tabs, tab.dataset.tabId));
		else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
			e.preventDefault();
			const r = tab.getBoundingClientRect();
			tabMenu(tab, { x: r.left, y: r.bottom + 4 });
		}
	});

	// A copy of the reader is only seen: its buttons, links and boxes wait until its pane is in focus.
	panesEl.addEventListener("click", (e) => {
		if (!e.target.closest(".pane-copy")) return;
		e.preventDefault();
		e.stopPropagation();
		const pane = e.target.closest(".pane[data-pane-id]");
		if (pane && !String(getSelection()).trim()) focusPane(pane.dataset.paneId);
	}, true);
	// A click on a pane out of focus puts it in focus (not the end of a drag to select words).
	panesEl.addEventListener("click", (e) => {
		const pane = e.target.closest(".pane");
		if (!pane || String(getSelection()).trim()) return;
		focusPane(pane.dataset.paneId);
	});
	panesEl.addEventListener("keydown", (e) => {
		const pane = e.target.closest(".pane");
		if (pane && e.key === "Enter") focusPane(pane.dataset.paneId);
	});
	// The workspace can scroll while the reader or Notepad is in focus. A click gives
	// that pane the route before any of its own controls can act.
	app.addEventListener("click", (e) => {
		const workspace = !isDrawer() && panesEl.querySelector(".pane--workspace");
		if (!workspace || e.target.closest("#editor")) return;
		e.preventDefault();
		e.stopPropagation();
		if (!String(getSelection()).trim()) focusPane(workspace.dataset.paneId);
	}, true);

	// Dragging the line between two panes. It follows the pointer, and the panes
	// take their new widths when it's let go: every step would lay the cards out again.
	const root = document.documentElement;
	panesEl.addEventListener("pointerdown", (e) => {
		const gap = e.target.closest(".pane-gap");
		if (!gap || e.button !== 0) return;
		e.preventDefault();
		const index = Number(gap.dataset.gap);
		const left = roomLeft();
		const width = roomWidth();
		const spans = paneSpans(tabs);
		// Each pane keeps at least 200px.
		const min = Math.min(0.45, 200 / width);
		const lo = spans[index].x + min;
		const hi = spans[index + 1].x + spans[index + 1].f - min;
		let x = spans[index + 1].x;
		gap.setPointerCapture(e.pointerId);
		gap.classList.add("pane-gap--dragging");
		root.classList.add("panes-resizing");
		const move = (ev) => {
			x = Math.min(hi, Math.max(lo, (ev.clientX - left) / width));
			gap.style.setProperty("--gap-x", String(x));
		};
		const end = () => {
			gap.removeEventListener("pointermove", move);
			gap.removeEventListener("pointerup", end);
			gap.removeEventListener("pointercancel", end);
			gap.classList.remove("pane-gap--dragging");
			root.classList.remove("panes-resizing");
			set(resizeAt(tabs, index, x, min), { route: false });
		};
		gap.addEventListener("pointermove", move);
		gap.addEventListener("pointerup", end);
		gap.addEventListener("pointercancel", end);
	});
	// A double-click on a line: every pane the same width again.
	panesEl.addEventListener("dblclick", (e) => {
		if (e.target.closest(".pane-gap")) set(evenPanes(tabs), { route: false });
	});
	// The arrow keys move a line too, a little at a time; Home makes the widths equal.
	panesEl.addEventListener("keydown", (e) => {
		const gap = e.target.closest(".pane-gap");
		if (!gap) return;
		const index = Number(gap.dataset.gap);
		const step = e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0;
		if (step) {
			e.preventDefault();
			set(resizeAt(tabs, index, paneSpans(tabs)[index + 1].x + step, Math.min(0.45, 200 / roomWidth())), { route: false });
			panesEl.querySelector(`[data-gap="${index}"]`)?.focus();
		} else if (e.key === "Home") {
			e.preventDefault();
			set(evenPanes(tabs), { route: false });
		}
	});

	// Back and Forward before the first tab, and Alt+Left and Alt+Right.
	initHistoryNav(strip);

	// Dragging a tab along its row, into another pane, or to a pane's side to split it.
	initTabDrag({ get: () => tabs, set });

	// Ctrl or Cmd with a click: a card, or a place in the side panel, opens in a
	// new tab. Caught before the cards' own taps, on a computer only.
	document.addEventListener(
		"click",
		(e) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.button !== 0 || isDrawer() || !tabs) return;
			if (workspacePath && app.contains(e.target)) return;
			if (e.target.closest(".lift, .select-bar, #canvas, .reader, .pop, input, textarea, [contenteditable]")) return;
			const path = placeAt(e.target);
			if (!path) return;
			e.preventDefault();
			e.stopPropagation();
			openInNewTab(path);
		},
		true,
	);
}
