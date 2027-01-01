// The tabs across the top on a computer, a row for each pane (index.html
// #strip; the rules are models/tabs.js, the taps controllers/strip.js). Each
// tab shows its place's icon and name. Drawn only when a tab, or a name it
// shows, has changed, so the many redraws of the cards never touch it.
//
// The panes share the room beside the side panel, each its own share
// (models/tabs.js: paneSpans; the lines between them drag). The one in focus
// is the app itself. When a card is in focus, its reader can sit beside
// the workspace instead of covering it (styles/home/side.css).
import { findIndex } from "../models/indexes.js";
import { typeIcon } from "../models/card-types.js";
import { cardType } from "../models/note.js";
import { shortName } from "../models/on-this-day.js";
import { orbitName } from "../models/orbit-on.js";
import { state } from "../models/state.js";
import { composer, parkedEdits } from "../models/composer-session.js";
import { session } from "../models/reader-session.js";
import { focusPane, frontPaneOf, isSettingsPath, paneSpans, tabIn } from "../models/tabs.js";
import { $ } from "./dom.js";
import { computer } from "./media-queries.js";
import { drawPanes } from "./panes.js";
import { copyWorkspace, dropIndexCopies } from "./pane-workspace.js";
import { sideWidth } from "./side.js";

export const strip = $("#strip");
const readerEl = $("#reader");
const root = document.documentElement;

const PLACES = { home: ["house", "Home"], cards: ["playing-cards-fan", "Cards"], canvas: ["grip", "Canvas"], index: ["list-tree", "Index"] };

const SETTINGS_NAMES = { settings: "Settings", profile: "Profile", notifications: "Notifications", display: "Display", ai: "AI", orbit: "Orbit", data: "Security & Data", usage: "Usage", extensions: "Extensions", legal: "Legal", privacy: "Privacy", terms: "Terms", about: "About", trash: "Trash", developer: "Developer" };

/** A tab's icon key, name, and whether it uses the shared card-type icon. */
function placeOf(path) {
	if (PLACES[path]) return PLACES[path];
	if (path === "chat") return ["circle", orbitName()];
	if (isSettingsPath(path)) {
		const head = path.split("/")[0];
		return [head === "trash" ? "trash" : "settings", SETTINGS_NAMES[head] || "Settings"];
	}
	const [kind, id] = [path.slice(0, path.indexOf("/")), path.slice(path.indexOf("/") + 1)];
	// A tab kept from when there was a Shelf opens the Index (controllers/router.js).
	if (path.startsWith("shelf")) return PLACES.index;
	if (kind === "index") return ["list-tree", findIndex(id)?.name || "An Index"];
	const note = state.notes.find((n) => n.id === id);
	if (kind === "canvas") return ["canvas", note ? shortName(note) : "Canvas", true];
	return [cardType(note) || "note", note ? shortName(note) : "A card", true];
}

/**
 * What a tab shows: its place, or the Notepad while it holds one (open in it, or set
 * aside there), so the writing has its own name in the tabs and isn't hidden under Home's.
 */
function tabPlace(t) {
	const parked = parkedEdits.get(t.id);
	const open = composer.tabId === t.id && document.getElementById("editor")?.classList.contains("editor--open");
	if (!open && !parked) return placeOf(t.path);
	const note = open ? state.editing : parked.note;
	return ["notebook-pen", note ? shortName(note) : "New card"];
}

const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;

let last = null;
let route = "";
let drawnSig = "";
let paneCount = 1;
let workspaceId = "";
let workspaceShare = 1;
let readerShare = 1;

/** Where the room for the panes starts: after the side panel, unless it's folded away. */
export const roomLeft = () => (root.classList.contains("side-folded") || root.classList.contains("cv-full") ? 0 : sideWidth());
// The window's width, kept from the last resize. Reading innerWidth on a phone
// makes the browser lay the page out first: read while the cards were being
// added, that took a third of a second at start (the Logs card's freezes).
let windowWidth = innerWidth;
addEventListener("resize", () => (windowWidth = innerWidth));
/** How wide the room for the panes is. */
export const roomWidth = () => windowWidth - roomLeft();

/**
 * How wide the workspace column is, for laying out its cards.
 */
export function liveWidth() {
	return computer.matches ? roomWidth() * workspaceShare : windowWidth;
}

/** Whether the reader's column has room for its notes beside the card. */
export function markNarrow() {
	root.classList.toggle("panes-narrow", computer.matches && paneCount > 1 && roomWidth() * readerShare < 900);
	const modal = String(!computer.matches || paneCount === 1);
	if (readerEl.getAttribute("aria-modal") !== modal) {
		readerEl.setAttribute("aria-modal", modal);
		document.getElementById("viewer").setAttribute("aria-modal", modal);
	}
}
addEventListener("resize", markNarrow);

// Back and Forward, at the start of the first row. Whether each has
// somewhere to go is kept here, so a redraw of the tabs keeps it.
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const HISTORY = [
	["back", "chevron-left", "Back", MAC ? "⌥←" : "Alt+Left"],
	["forward", "chevron-right", "Forward", MAC ? "⌥→" : "Alt+Right"],
];
const canGo = { back: false, forward: false };

function historyEls() {
	const nav = document.createElement("div");
	nav.className = "strip__history";
	for (const [way, ic, name, keys] of HISTORY) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "strip__btn strip__go";
		btn.dataset.history = way;
		btn.setAttribute("aria-label", name);
		btn.setAttribute("aria-keyshortcuts", way === "back" ? "Alt+ArrowLeft" : "Alt+ArrowRight");
		btn.title = `${name} (${keys})`;
		btn.disabled = !canGo[way];
		btn.innerHTML = icon(ic);
		nav.append(btn);
	}
	return nav;
}

/** Turns Back and Forward on or off (controllers/history-nav.js asks after each step). */
export function markHistory(back, forward) {
	canGo.back = back;
	canGo.forward = forward;
	for (const btn of strip.querySelectorAll("[data-history]")) btn.disabled = !canGo[btn.dataset.history];
}

/** What the strip shows of a group, for the signature that decides a redraw. */
const groupSig = (g) => (g ? `${g.name}~${g.color}${g.collapsed ? "~c" : ""}` : "");

function tabEl(t, on, group) {
	// A tab is two buttons side by side: its name (which brings it to the
	// front) and its ×. The one in front of the pane in focus is the page you're on.
	const tab = document.createElement("div");
	tab.className = "strip__tab";
	tab.dataset.tabId = t.id;
	tab.classList.toggle("strip__tab--on", on);
	const [ic, name, isCard] = tabPlace(t);
	const glyph = isCard ? typeIcon(ic, "icon icon--16") : icon(ic);
	tab.title = t.muted ? `${name} (muted)` : name;
	tab.classList.toggle("strip__tab--pinned", !!t.pinned);
	tab.classList.toggle("strip__tab--muted", !!t.muted);
	if (group) {
		tab.classList.add("strip__tab--grouped");
		tab.dataset.group = t.group;
		tab.dataset.color = group.color;
	}
	// A pinned tab is only its icon and has no ×; a muted one wears a small crossed speaker.
	tab.innerHTML = `<button class="strip__pick" type="button">${glyph}<span class="strip__name"></span>${t.muted ? `<span class="strip__muted">${icon("volume-x")}</span>` : ""}</button>${t.pinned ? "" : `<button class="strip__close" type="button" data-tab-close>${icon("x")}</button>`}`;
	tab.querySelector(".strip__name").textContent = name;
	tab.querySelector(".strip__pick").setAttribute("aria-label", `${t.pinned ? "Pinned tab: " : ""}${name}${t.muted ? ", muted" : ""}`);
	tab.querySelector(".strip__close")?.setAttribute("aria-label", `Close ${name}`);
	return tab;
}

function chipEl(gid, group, count) {
	const chip = document.createElement("button");
	chip.type = "button";
	chip.className = "strip__group";
	chip.dataset.groupId = gid;
	chip.dataset.color = group.color;
	chip.classList.toggle("strip__group--bare", !group.name);
	chip.classList.toggle("strip__group--folded", !!group.collapsed);
	chip.setAttribute("aria-expanded", String(!group.collapsed));
	const name = document.createElement("span");
	name.className = "strip__group-name";
	name.textContent = group.name;
	chip.append(name);
	if (group.collapsed) {
		const n = document.createElement("span");
		n.className = "strip__group-count";
		n.textContent = String(count);
		chip.append(n);
	}
	const what = group.name ? `Tab group ${group.name}` : "Tab group";
	const tabsWord = `${count} ${count === 1 ? "tab" : "tabs"}`;
	chip.setAttribute("aria-label", `${what}, ${tabsWord}`);
	chip.title = `${what} (${tabsWord}). Click to ${group.collapsed ? "open" : "fold"}, right-click for more`;
	return chip;
}

/**
 * Draws the tabs and returns the workspace route beside the reader or Notepad, if any.
 * With no arguments, redraws from the last tabs and route.
 */
export function drawStrip(tabs = last, path = route, { hold = false } = {}) {
	if (!tabs) return;
	last = tabs;
	route = path;
	const focusedPane = focusPane(tabs);
	const reader = frontPaneOf(tabs, session.tabId);
	const editor = frontPaneOf(tabs, composer.tabId);
	const overlay = path === "editor" || path.startsWith("note/");
	const candidates = overlay ? tabs.panes.filter((p) => {
		const place = tabIn(p).path;
		return p !== focusedPane && p !== editor && !parkedEdits.has(p.active) && (place === "home" || place === "cards" || place === "index" || place.startsWith("index/"));
	}) : [];
	const beside = candidates.find((p) => p.id === workspaceId) || candidates[0];
	const workspace = beside || focusedPane;
	// The cards or an Index are leaving a pane that stays on screen: a copy keeps their place there.
	const left = workspace.id !== workspaceId && tabs.panes.find((p) => p.id === workspaceId);
	if (left && computer.matches) copyWorkspace(tabIn(left).path);
	dropIndexCopies(new Set(tabs.panes.flatMap((p) => p.list.map((t) => t.path))));
	if (path !== "editor" || beside) workspaceId = workspace.id;
	const spans = paneSpans(tabs);
	const besidePath = beside && tabIn(beside).path;
	const live = spans.find((s) => s.id === tabs.focus);
	const app = spans.find((s) => s.id === workspace.id);
	const readerSpan = spans.find((s) => s.id === reader?.id) || live;
	const editorSpan = spans.find((s) => s.id === editor?.id) || live;
	paneCount = spans.length;
	readerShare = readerSpan.f;
	workspaceShare = app.f;
	root.style.setProperty("--live-x", String(live.x));
	root.style.setProperty("--live-f", String(live.f));
	root.style.setProperty("--reader-x", String(readerSpan.x));
	root.style.setProperty("--reader-f", String(readerSpan.f));
	root.style.setProperty("--editor-x", String(editorSpan.x));
	root.style.setProperty("--editor-f", String(editorSpan.f));
	root.style.setProperty("--workspace-x", String(app.x));
	root.style.setProperty("--workspace-f", String(app.f));
	root.classList.toggle("panes-split", paneCount > 1);
	markNarrow();
	// Window controls take up padding inside the tracks, so the split stays aligned.
	strip.style.gridTemplateColumns = spans.map(({ f }) => `minmax(0, ${f}fr)`).join(" ");
	if (computer.matches) drawPanes(tabs, spans, beside?.id, new Set([reader?.id, editor?.id]), { hold });
	const sig = tabs.panes.map((p) => `${p.id}:${p.active}:${p.list.map((t) => `${t.id}=${tabPlace(t).join(":")}${t.pinned ? "!" : ""}${t.muted ? "m" : ""}${t.group ? `g${t.group}:${groupSig(tabs.groups?.[t.group])}` : ""}`).join(",")}`).join("|");
	if (sig === drawnSig) {
		markTabFocus(tabs.focus);
		return besidePath;
	}
	drawnSig = sig;
	const focus = document.activeElement;
	const focusedTabId = focus?.closest(".strip__tab")?.dataset.tabId;
	const wasClose = focus?.hasAttribute("data-tab-close");
	const scroll = new Map(Array.from(strip.querySelectorAll(".strip__pane"), (pane) => [pane.dataset.paneId, pane.querySelector(".strip__tabs").scrollLeft]));
	const rows = tabs.panes.map((p, i) => {
		const pane = document.createElement("div");
		pane.className = "strip__pane";
		pane.dataset.paneId = p.id;
		if (i === 0) {
			// The panel's button, there only while the panel is folded away (styles/home/side.css).
			const open = document.createElement("button");
			open.type = "button";
			open.className = "strip__btn";
			open.dataset.sideOpen = "";
			open.setAttribute("aria-label", "Show the menu");
			open.title = "Show the menu";
			open.innerHTML = icon("panel-left");
			pane.append(open, historyEls());
		}
		const row = document.createElement("div");
		row.className = "strip__tabs";
		// A group's name and color come once, as a chip, before its first tab in
		// this row. A click folds its tabs away or opens them (like Edge); a
		// folded group is only its chip, with how many tabs it holds.
		const seen = new Set();
		for (const t of p.list) {
			const group = t.group ? tabs.groups?.[t.group] : null;
			if (group && !seen.has(t.group)) {
				seen.add(t.group);
				row.append(chipEl(t.group, group, p.list.filter((m) => m.group === t.group).length));
			}
			if (!group?.collapsed) row.append(tabEl(t, t.id === p.active, group));
		}
		const add = document.createElement("button");
		add.type = "button";
		add.className = "strip__btn";
		add.dataset.tabNew = "";
		add.setAttribute("aria-label", "New tab");
		add.title = "New tab";
		add.innerHTML = icon("plus");
		pane.append(row, add);
		return pane;
	});
	strip.replaceChildren(...rows);
	for (const pane of rows) pane.querySelector(".strip__tabs").scrollLeft = scroll.get(pane.dataset.paneId) || 0;
	markTabFocus(tabs.focus);
	if (focusedTabId && !focus.isConnected) {
		const tab = strip.querySelector(`[data-tab-id="${CSS.escape(focusedTabId)}"]`);
		(tab?.querySelector(wasClose ? ".strip__close" : ".strip__pick") || strip.querySelector('.strip__pick[aria-current="page"]'))?.focus({ preventScroll: true });
	}
	return besidePath;
}

function markTabFocus(id) {
	for (const pane of strip.children) {
		const focused = pane.dataset.paneId === id;
		pane.classList.toggle("strip__pane--focus", focused && paneCount > 1);
		const pick = pane.querySelector(".strip__tab--on .strip__pick");
		if (focused && !pick?.hasAttribute("aria-current")) pick?.setAttribute("aria-current", "page");
		else if (!focused) pick?.removeAttribute("aria-current");
	}
}
