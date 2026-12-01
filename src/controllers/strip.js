// The tabs across the top on a computer: they follow the route
// (controllers/router.js calls followTabs), a tap brings one to the front,
// × or a middle click closes it, + opens a new one on Home, Ctrl or Cmd with
// a click opens a card or place in a new tab, and a tab can be dragged to a
// new spot. Kept on this device only. The rules are models/tabs.js; the
// drawing is views/strip.js.
import { activeTab, closeTab, dropMissing, followRoute, isTabPath, moveTab, openTab, pickTab, readTabs } from "../models/tabs.js";
import { findBox } from "../models/shelf.js";
import { state } from "../models/state.js";
import { isDrawer } from "../views/side.js";
import { drawStrip, strip } from "../views/strip.js";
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

function set(next) {
	if (next === tabs) return;
	tabs = next;
	save();
}

/** A place that still exists: a deleted card or box leaves its tab on Home. */
function exists(path) {
	if (path.startsWith("note/") || path.startsWith("canvas/")) return state.notes.some((n) => n.id === path.slice(path.indexOf("/") + 1));
	if (path.startsWith("shelf/")) return !!findBox(path.slice(6));
	return true;
}

/** The route changed: the tab in front follows it (or a tab already there comes forward). */
export function followTabs(path) {
	if (!tabs) tabs = load();
	if (!started) {
		// The app just opened: the tabs kept from last time stay as they were, and
		// the place it opened on gets a tab of its own if none has it.
		started = true;
		set(dropMissing(tabs, exists));
		if (isTabPath(path) && activeTab(tabs).path !== path) {
			const there = tabs.list.find((t) => t.path === path);
			set(there ? pickTab(tabs, there.id) : openTab(tabs, path));
		}
	} else set(followRoute(tabs, path));
	drawStrip(tabs);
}

/** Opens `path` in a new tab, in front. */
export function openInNewTab(path) {
	set(openTab(tabs, path));
	drawStrip(tabs);
	go(path);
}

function show(id) {
	set(pickTab(tabs, id));
	drawStrip(tabs);
	const path = activeTab(tabs).path;
	if (parseHash().path !== path) go(path);
}

function close(id) {
	const wasFront = tabs.active === id;
	set(closeTab(tabs, id));
	drawStrip(tabs);
	if (wasFront || tabs.list.length === 1) {
		const path = activeTab(tabs).path;
		if (parseHash().path !== path) go(path);
	}
}

/** Where a click on a card or a link to a place would go, if anywhere. */
function placeAt(target) {
	const tile = target.closest(".tile[data-id], .box__card[data-id]");
	if (tile) return `note/${tile.dataset.id}`;
	const nav = target.closest("[data-nav]");
	return nav && isTabPath(nav.dataset.nav) ? nav.dataset.nav : "";
}

export function initStrip() {
	strip.addEventListener("click", (e) => {
		if (e.target.closest("[data-tab-new]")) return openInNewTab("home");
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		if (e.target.closest("[data-tab-close]")) close(tab.dataset.tabId);
		else show(tab.dataset.tabId);
	});
	// A middle click closes a tab, as in a browser.
	strip.addEventListener("auxclick", (e) => {
		const tab = e.button === 1 && e.target.closest(".strip__tab");
		if (tab) {
			e.preventDefault();
			close(tab.dataset.tabId);
		}
	});
	strip.addEventListener("mousedown", (e) => {
		if (e.button === 1 && e.target.closest(".strip__tab")) e.preventDefault(); // no scroll mode
	});
	// The arrow keys move along the tabs; Delete closes one.
	strip.addEventListener("keydown", (e) => {
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		const at = tabs.list.findIndex((t) => t.id === tab.dataset.tabId);
		if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			const next = tabs.list[(at + (e.key === "ArrowRight" ? 1 : -1) + tabs.list.length) % tabs.list.length];
			show(next.id);
			strip.querySelector(`[data-tab-id="${CSS.escape(next.id)}"] .strip__pick`)?.focus();
		} else if (e.key === "Delete") close(tab.dataset.tabId);
	});

	// Dragging a tab to a new spot.
	let dragged = "";
	strip.addEventListener("dragstart", (e) => {
		const tab = e.target.closest(".strip__tab");
		if (!tab) return;
		dragged = tab.dataset.tabId;
		tab.classList.add("strip__tab--dragging");
		e.dataTransfer.effectAllowed = "move";
		e.dataTransfer.setData("text/plain", "");
	});
	strip.addEventListener("dragover", (e) => {
		if (dragged) e.preventDefault();
	});
	strip.addEventListener("drop", (e) => {
		if (!dragged) return;
		e.preventDefault();
		const tabsEls = [...strip.querySelectorAll(".strip__tab")].filter((t) => t.dataset.tabId !== dragged);
		const index = tabsEls.findIndex((t) => {
			const r = t.getBoundingClientRect();
			return e.clientX < r.left + r.width / 2;
		});
		set(moveTab(tabs, dragged, index < 0 ? tabsEls.length : index));
		drawStrip(tabs);
	});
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
			if (e.target.closest(".lift, .select-bar, #canvas, .reader, input, textarea, [contenteditable]")) return;
			const path = placeAt(e.target);
			if (!path) return;
			e.preventDefault();
			e.stopPropagation();
			openInNewTab(path);
		},
		true,
	);
}
