import { session } from "../models/reader-session.js";
import { composer } from "../models/composer-session.js";
import { holdEndless } from "../utils/motion.js";
import { scheduleWindow } from "../views/thread/virtual.js";
import { wakeCards } from "../views/thread/thread.js";
import { isDrawer, markSide, setDrawer } from "../views/side.js";
import { focusedTab, followTabs, openInNewTab, restoreHistoryTab, tabBeside } from "./strip.js";
// The router: the hash in the address (#/note/<id>, #/settings, …) says what
// is open, so the back button works. Also the links and back buttons that
// change it.
import { state } from "../models/state.js";
import { hideSheet } from "../views/components/sheet.js";
import { editor } from "../views/composer/elements.js";
import { $, $$ } from "../views/dom.js";
import { app, searchInput } from "../views/elements.js";
import { renderBlockOptions, renderDatesToggle, renderTextSizeOptions, renderThemeOptions } from "../views/settings/display.js";
import { renderProfile } from "../views/settings/profile.js";
import { renderReminders } from "../views/settings/reminders.js";
import { closeShelf, openBoxId, renderBox, renderShelf } from "../views/shelf.js";
import { closeCanvas, openCanvas } from "./canvas/index.js";
import { leaveEditor, parkTabEdit } from "./composer/composer.js";
import { closeReader, openReader } from "./reader/index.js";
import { renderData } from "./settings/data.js";
import { setTextSize, setTheme } from "./settings/display.js";
import { renderPicturePage, resetDeleteConfirm, resetLogout } from "./settings/profile.js";
import { renderUsage } from "./settings/usage.js";
import { openAi, paintSpaceUsage } from "./settings/ai.js";
import { closeTrash, renderTrash } from "./trash.js";
import { closeDebug, renderDebug } from "./debug.js";
import { openDeveloperPage, openRecoveryPage } from "./developer-gate.js";
import { log, metric } from "../models/telemetry.js";
import { settle } from "../utils/motion.js";
import { openQuickSettings } from "./quick-settings.js";
import { syncDoor } from "../views/door.js";

// An agent (Claude, ChatGPT…) asking to connect sends the person to
// /oauth/authorize, which is this app. What it asked is put aside for the
// Connect page (controllers/settings/extensions.js) and the address becomes
// an ordinary route. It is picked up again after a trip to Google's sign-in.
const AGENT_KEY = "sy_agent_request";
try {
	if (location.pathname === "/oauth/authorize") {
		const p = new URLSearchParams(location.search);
		const ask = Object.fromEntries(["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method"].map((k) => [k, p.get(k) || ""]));
		sessionStorage.setItem(AGENT_KEY, JSON.stringify({ ...ask, at: Date.now() }));
		history.replaceState(null, "", "/#/extensions/connect");
	} else if (!location.hash) {
		const ask = JSON.parse(sessionStorage.getItem(AGENT_KEY) || "null");
		if (ask && Date.now() - ask.at < 15 * 60 * 1000) history.replaceState(null, "", location.pathname + location.search + "#/extensions/connect");
	}
} catch (_) {
	/* storage blocked: the Connect page says nothing is waiting */
}

const pages = $$(".page");
const pageBackdrop = $("#page-backdrop");
const PARENT = {
	profile: "settings",
	notifications: "settings",
	display: "settings",
	ai: "settings",
	data: "settings",
	usage: "settings",
	extensions: "settings",
	"extensions/connect": "extensions",
	legal: "settings",
	privacy: "legal",
	terms: "legal",
	about: "settings",
	recovery: "settings",
	developer: "settings",
	"developer/volume": "developer",
	"profile/name": "profile",
	"profile/picture": "profile",
	"profile/logout": "profile",
	"profile/delete": "profile",
	"display/theme": "display",
	"display/text-size": "display",
};

// A box's page is one page for every box: shelf/<box id> opens "shelf/box"; an Index's, index/<id> opens "index/detail".
const pageOf = (p) => (p.startsWith("shelf/") ? "shelf/box" : p.startsWith("index/") ? "index/detail" : p);
const parentOf = (p) => (p.startsWith("shelf/") ? "shelf" : p.startsWith("index/") ? "index" : PARENT[p]);

export function parseHash() {
	const raw = location.hash.replace(/^#\/?/, "");
	const [path, qs] = raw.split("?");
	const params = new URLSearchParams(qs || "");
	return { path: path || "home", from: params.get("from") || "" };
}

export function go(path, { from = "", replace = false } = {}) {
	// While the Notepad is open in this tab, a card opens in a new tab beside
	// it (a computer has tabs), so the writing stays as it is in its own.
	if (path.startsWith("note/") && parseHash().path === "editor" && composer.tabId && composer.tabId === focusedTab()?.id && !composer.leaving && !isDrawer()) return openInNewTab(path);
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

/** Which view a route shows. A settings page, the editor, or a card opens over the current view. */
function viewOf(path) {
	if (path === "home") return "home";
	if (path === "cards") return "cards";
	if (path === "shelf" || path.startsWith("shelf/")) return "shelf";
	if (path === "canvas" || path.startsWith("canvas/")) return "canvas";
	return "";
}

/**
 * Puts a view in front at once (the route follows): Home's doorway, the
 * cards, the boxes or the canvas. The others stay as they were, hidden, so
 * coming back finds them where they were left. Cards is drawn the first time.
 */
export function showView(view) {
	app.classList.toggle("app--door", view === "home");
	app.classList.toggle("app--cards", view === "cards");
	app.classList.toggle("app--shelf", view === "shelf");
	app.classList.toggle("app--canvas", view === "canvas");
	if (view === "cards") wakeCards();
	syncDoor();
}

/**
 * Cards, ready to type in its search row. The view is put in front within
 * the tap, so the cursor can go in (a phone opens its keyboard only then).
 */
export function openCardsSearch() {
	showView("cards");
	if (parseHash().path !== "cards") go("cards");
	searchInput.focus({ preventScroll: true });
}

let routeGeneration = 0;
// Whether every page's endless motion has been looked at once (drawRoute).
let pagesHeld = false;
const desktop = matchMedia("(min-width: 1024px)");
export async function renderRoute({ refresh = false } = {}) {
 if (!state.ready) return;
 const generation = ++routeGeneration;
	const t0 = performance.now();
	try {
		await drawRoute(generation, refresh);
	} finally {
		const ms = performance.now() - t0;
		const { path } = parseHash();
		metric("Page open ms", ms);
		log("Router", `${path.startsWith("note/") ? "note" : path} opened in ${Math.round(ms)}ms`, { level: "routine" });
	}
}

async function drawRoute(generation = routeGeneration, refresh = false) {
	const { path, from } = parseHash();
	// The Shelf lives in the Index now (models/indexes.js: mergeShelves): an old
	// link to it, or to a box, opens the Index the box became.
	if (path === "shelf" || path.startsWith("shelf/")) {
		const boxId = path.slice(6);
		const box = boxId && state.boxes.find((b) => b.id === boxId);
		// Merged already, or about to be: its own Index, or the one of the same name it joins.
		const merged = boxId && (state.indexes.find((x) => x.id === `box-${boxId}` || (x.from || []).includes(boxId)) || (box && state.indexes.find((x) => x.name.toLowerCase() === box.name.trim().toLowerCase())));
		go(merged ? `index/${merged.id}` : box ? `index/box-${boxId}` : "index", { replace: true });
		return;
	}
	if (!restoreHistoryTab(history.state?.syTab, path)) return;
	if (path === "editor" && (!editor.classList.contains("editor--open") || composer.tabId !== focusedTab()?.id)) {
		go(focusedTab()?.path || "home", { replace: true });
		return;
	}
	if (path !== "editor" && editor.classList.contains("editor--open") && !tabBeside(composer.tabId)) {
		const closed = focusedTab()?.id === composer.tabId ? await leaveEditor() : parkTabEdit(composer.tabId);
		if (closed === false) { history.replaceState(history.state, "", "#/editor"); return; }
	}
	const beside = followTabs(path);
	const readingId = path.startsWith("note/") ? path.slice(5) : "";
	const onCanvas = path === "canvas" || path.startsWith("canvas/");
	const current = () => generation === routeGeneration;
	const keepReader = session.note && tabBeside(session.tabId, `note/${session.note.id}`);
	const canLeave = readingId
		? await openReader(readingId, { tabId: focusedTab().id, current, refresh })
		: keepReader || await closeReader({ current, restoreFocus: path !== "editor" && !document.documentElement.classList.contains("panes-split") });
	if (!current()) return;
	if (canLeave === false) {
		if (session.note) {
			const readerPath = `note/${session.note.id}`;
			history.replaceState({ ...history.state, syTab: session.tabId }, "", `#/${readerPath}`);
			restoreHistoryTab(session.tabId, readerPath);
		}
		return;
	}
	const workspace = (!isDrawer() && beside) || path;
	const open = new Set();
	let p = workspace;
	while (p && p !== "home") {
		open.add(pageOf(p));
		if (from === "home" && p === "profile") break;
		p = parentOf(p);
	}
	pages.forEach((el) => {
		const on = open.has(el.dataset.page);
		const opening = on && !el.classList.contains("page--open");
		const closing = !on && el.classList.contains("page--open");
		el.classList.toggle("page--open", on);
		// A closed page is off the screen: its endless motion is held (utils/motion.js),
		// as it closes and, for every page, on the first drawing.
		if (opening || closing || !pagesHeld) holdEndless(el, !on);
		// A page that's just arriving: its rows settle in one by one behind it
		// (not Settings or Profile, which just appear).
		if (opening && el.dataset.page !== "settings" && el.dataset.page !== "profile") settle(el);
		el.setAttribute("aria-hidden", String(!on));
	});
	pagesHeld = true;
	// A page opened from Home, Cards, Shelf or Canvas keeps that view under it.
	const view = viewOf(workspace);
	const onTab = path === "editor" || (view !== "" && !workspace.startsWith("shelf/"));
	if (view) showView(view);
	else syncDoor();
	// Back on the cards: which ones belong in the page is judged again (it waits behind other views).
	if (view === "cards") scheduleWindow();
	// The side panel lights where you are; a phone's drawer closes on the way.
	// The Notepad is its own place: New Card lights while it is open.
	markSide(path);
	setDrawer(false);
	pageBackdrop.classList.toggle("page-backdrop--visible", workspace.startsWith("shelf/") || (!onTab && !readingId));
	const profile = pages.find((el) => el.dataset.page === "profile");
	const useEl = profile.querySelector("[data-back-icon]");
	useEl.setAttribute("href", from === "home" ? "#i-x" : "#i-arrow-left");
	profile.querySelector("[data-back]").setAttribute("aria-label", from === "home" ? "Close" : "Back");

	if (workspace === "shelf") renderShelf();
	else if (workspace.startsWith("shelf/")) {
		// The box was deleted (here or on another device): back to the shelf.
		const id = workspace.slice(6);
		if ((workspace === path || openBoxId() !== id) && !renderBox(id) && workspace === path) {
			history.replaceState(history.state, "", "#/shelf");
			drawRoute();
			return;
		}
	} else closeShelf();
	if (onCanvas) openCanvas(path.slice(7));
	else closeCanvas();
	if (path === "trash") renderTrash();
	else closeTrash();
	if (path === "debug") renderDebug();
	else closeDebug();
	// Indexes: loaded when first opened, with their styles (controllers/indexes.js).
	if (workspace === "index" || workspace.startsWith("index/")) import("./indexes.js").then((m) => m.openIndexPage(workspace));
	if (path === "recovery") openRecoveryPage();
	if (path === "developer" || path === "developer/volume") openDeveloperPage(path);
	if (path === "profile") renderProfile();
	if (path === "profile/name") {
		$("#name-input").value = state.name;
		setTimeout(() => $("#name-input").focus(), 500);
	}
	if (path === "profile/picture") renderPicturePage();
	if (path === "notifications") renderReminders();
	if (path === "display/theme") renderThemeOptions();
	if (path === "display/text-size") renderTextSizeOptions();
	if (path === "display") {
		renderDatesToggle();
		renderBlockOptions();
	}
	if (path === "data") renderData();
	if (path === "usage") {
		renderUsage();
		paintSpaceUsage();
	}
	if (path === "ai") openAi();
	// Loaded when first opened: few people make keys, and home shouldn't wait for it.
	if (path === "extensions" || path === "extensions/connect") import("./settings/extensions.js").then((m) => m.openExtensions(path));
	if (path === "profile/logout") resetLogout();
	if (path === "profile/delete") resetDeleteConfirm();
	if (!onTab && !readingId) {
		const current = pages.find((el) => el.dataset.page === pageOf(path));
		if (current && path !== "profile/name") setTimeout(() => current.focus({ preventScroll: true }), 500);
	} else {
		hideSheet(true);
	}
}

// A switch of tabs draws its route at once, in the same frame as the tabs
// (controllers/strip.js): the hash's own event, a moment later, has nothing left to do.
let drawnUrl = "";
export function renderNow() {
	drawnUrl = location.href;
	return renderRoute();
}

export function initRouter() {
	window.addEventListener("hashchange", (e) => {
		const done = drawnUrl && e.newURL === drawnUrl;
		drawnUrl = "";
		if (!done) renderRoute();
	});
	desktop.addEventListener("change", () => {
		if (document.documentElement.classList.contains("panes-split")) renderRoute();
	});
	document.addEventListener("click", (e) => {
		const nav = e.target.closest("[data-nav]");
		if (nav) {
			go(nav.dataset.nav);
			return;
		}
		const back = e.target.closest("[data-back]");
		if (back) {
			if (history.length > 1) history.back();
			else go("home");
			return;
		}
		const themeOption = e.target.closest("[data-theme-option]");
		if (themeOption) {
			setTheme(themeOption.dataset.themeOption);
			return;
		}
		const textSizeOption = e.target.closest("[data-text-size-option]");
		if (textSizeOption) {
			setTextSize(textSizeOption.dataset.textSizeOption);
		}
	});
	pageBackdrop.addEventListener("click", () => {
		if (history.length > 1) history.back();
		else go("home");
	});
	// The avatar (the side panel's, Home's, the cards' bar) opens the quick settings menu.
	// On a phone the side panel's name goes straight to Settings, as its gear does:
	// a menu over the drawer was one step too many there.
	const phone = window.matchMedia("(max-width: 1023px)");
	const sideProfile = document.querySelector(".side__profile");
	const syncProfile = () => {
		if (!sideProfile) return;
		if (phone.matches) {
			sideProfile.removeAttribute("aria-haspopup");
			sideProfile.removeAttribute("aria-expanded");
		} else {
			sideProfile.setAttribute("aria-haspopup", "menu");
			sideProfile.setAttribute("aria-expanded", "false");
		}
	};
	syncProfile();
	phone.addEventListener("change", syncProfile);
	$$("[data-open-profile]").forEach((btn) =>
		btn.addEventListener("click", () => {
			const gear = btn.classList.contains("side__profile") && phone.matches && btn.parentElement.querySelector('[data-nav="settings"]');
			if (gear) gear.click();
			else openQuickSettings(btn);
		}),
	);
}
