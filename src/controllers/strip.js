// The tabs across the top on a computer, in panes side by side (the rules
// are models/tabs.js; the drawing views/strip.js and views/panes.js). They
// follow the route (controllers/router.js calls followTabs). A tap brings a
// tab to the front of its pane and puts that pane in focus; a click on a pane
// does the same for its tab. × or a middle click closes a tab, + opens a new
// one, Ctrl or Cmd with a click opens a card or place in a new tab, and a tab
// can be dragged along its row or into another pane. A right-click offers
// Split right, Duplicate and closing. The line between two panes drags to
// share the room differently. Kept on this device only.
import { MAX_PANES, activeTab, evenPanes, paneSpans, resizeAt, closeOthers, closePane, closeRight, closeTab, dropMissing, duplicateTab, focusOn, followRoute, isTabPath, moveTab, openPane, openTab, paneOf, pickTab, readTabs, splitRight } from "../models/tabs.js";
import { findBox } from "../models/shelf.js";
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { toast } from "../views/components/sheet.js";
import { panesEl } from "../views/panes.js";
import { isDrawer } from "../views/side.js";
import { drawStrip, roomLeft, roomWidth, strip } from "../views/strip.js";
import { go, parseHash } from "./router.js";

const KEY = "sy-tabs";
let tabs = null;
let started = false;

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
function set(next, { route = true } = {}) {
	if (next !== tabs) {
		tabs = next;
		save();
	}
	drawStrip(tabs);
	const path = activeTab(tabs).path;
	if (route && parseHash().path !== path) go(path);
}

/** A place that still exists: a deleted card or box leaves its tab on Home. */
function exists(path) {
	if (path.startsWith("note/") || path.startsWith("canvas/")) return state.notes.some((n) => n.id === path.slice(path.indexOf("/") + 1));
	if (path.startsWith("shelf/")) return !!findBox(path.slice(6));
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
		set(next, { route: false });
	} else set(followRoute(tabs, path), { route: false });
}

/** Opens `path` in a new tab of the pane in focus. */
export function openInNewTab(path) {
	set(openTab(tabs, path));
}

/** Opens `path` in a new pane on the right, to read beside the one in focus (a phone just opens it). */
export function openInSplit(path) {
	if (isDrawer()) return go(path);
	if (tabs.panes.length >= MAX_PANES) return toast(`Up to ${MAX_PANES} panes side by side. Close one first`);
	set(openPane(tabs, path));
}

function tabMenu(tabEl, at) {
	const id = tabEl.dataset.tabId;
	const pane = paneOf(tabs, id);
	if (!pane) return;
	const last = pane.list[pane.list.length - 1].id === id;
	const items = [
		{ id: "split", label: "Split right", key: "V", disabled: tabs.panes.length >= MAX_PANES, title: tabs.panes.length >= MAX_PANES ? `Up to ${MAX_PANES} panes` : "" },
		{ id: "duplicate", label: "Duplicate", key: "U" },
		"-",
		{ id: "close", label: "Close", key: "W" },
		{ id: "others", label: "Close others", key: "O", disabled: pane.list.length === 1 },
		{ id: "right", label: "Close tabs to the right", key: "R", disabled: last },
	];
	if (tabs.panes.length > 1) items.push({ id: "pane", label: "Close this pane", key: "P" });
	openPopMenu({
		items,
		at,
		label: "Tab",
		onPick: (what) => {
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
	strip.addEventListener("click", (e) => {
		const add = e.target.closest("[data-tab-new]");
		if (add) return set(openTab(tabs, "home", Date.now(), { pane: add.closest(".strip__pane").dataset.paneId }));
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		if (e.target.closest("[data-tab-close]")) set(closeTab(tabs, tab.dataset.tabId));
		else set(pickTab(tabs, tab.dataset.tabId));
	});
	strip.addEventListener("contextmenu", (e) => {
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		e.preventDefault();
		tabMenu(tab, { x: e.clientX, y: e.clientY });
	});
	// A middle click closes a tab, as in a browser.
	strip.addEventListener("auxclick", (e) => {
		const tab = e.button === 1 && e.target.closest(".strip__tab");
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
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		const pane = paneOf(tabs, tab.dataset.tabId);
		const at = pane.list.findIndex((t) => t.id === tab.dataset.tabId);
		if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			const next = pane.list[(at + (e.key === "ArrowRight" ? 1 : -1) + pane.list.length) % pane.list.length];
			set(pickTab(tabs, next.id));
			strip.querySelector(`[data-tab-id="${CSS.escape(next.id)}"] .strip__pick`)?.focus();
		} else if (e.key === "Delete") set(closeTab(tabs, tab.dataset.tabId));
		else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
			e.preventDefault();
			const r = tab.getBoundingClientRect();
			tabMenu(tab, { x: r.left, y: r.bottom + 4 });
		}
	});

	// A click on a pane out of focus puts it in focus (not the end of a drag to select words).
	panesEl.addEventListener("click", (e) => {
		const pane = e.target.closest(".pane");
		if (!pane || String(getSelection()).trim()) return;
		set(focusOn(tabs, pane.dataset.paneId));
	});
	panesEl.addEventListener("keydown", (e) => {
		const pane = e.target.closest(".pane");
		if (pane && e.key === "Enter") set(focusOn(tabs, pane.dataset.paneId));
	});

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

	// Dragging a tab along its row, into another pane's row, or onto a pane.
	let dragged = "";
	const dropSpot = (e) => {
		const row = e.target.closest(".strip__pane");
		if (row) {
			const others = [...row.querySelectorAll(".strip__tab")].filter((t) => t.dataset.tabId !== dragged);
			const index = others.findIndex((t) => {
				const r = t.getBoundingClientRect();
				return e.clientX < r.left + r.width / 2;
			});
			return { pane: row.dataset.paneId, index: index < 0 ? others.length : index };
		}
		const pane = e.target.closest(".pane");
		return pane ? { pane: pane.dataset.paneId, index: Infinity } : null;
	};
	const over = (e) => {
		if (dragged && dropSpot(e)) e.preventDefault();
	};
	const drop = (e) => {
		const spot = dragged && dropSpot(e);
		if (!spot) return;
		e.preventDefault();
		set(moveTab(tabs, dragged, spot.pane, spot.index));
	};
	strip.addEventListener("dragstart", (e) => {
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		dragged = tab.dataset.tabId;
		tab.classList.add("strip__tab--dragging");
		e.dataTransfer.effectAllowed = "move";
		e.dataTransfer.setData("text/plain", "");
	});
	for (const el of [strip, panesEl]) {
		el.addEventListener("dragover", over);
		el.addEventListener("drop", drop);
	}
	strip.addEventListener("dragend", () => {
		dragged = "";
		strip.querySelector(".strip__tab--dragging")?.classList.remove("strip__tab--dragging");
	});

	// Ctrl or Cmd with a click: a card, or a place in the side panel, opens in a
	// new tab. Caught before the cards' own taps, on a computer only.
	document.addEventListener(
		"click",
		(e) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.button !== 0 || isDrawer() || !tabs) return;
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
