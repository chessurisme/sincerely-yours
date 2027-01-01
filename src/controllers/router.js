import { session } from "../models/reader-session.js";
import { composer } from "../models/composer-session.js";
import { holdEndless } from "../utils/motion.js";
import { scheduleWindow } from "../views/thread/virtual.js";
import { wakeCards } from "../views/thread/thread.js";
import { isDrawer, markSide, setDrawer } from "../views/side.js";
import { focusedTab } from "../models/open-tabs.js";
import { go, goBack, initRoute, parseHash, renderRoute } from "./route.js";
import { followTabs, restoreHistoryTab, tabBeside } from "./strip.js";
// The router: the hash in the address (#/note/<id>, #/settings, …) says what
// is open, so the back button works. Also the links and back buttons that
// change it (reading and changing the address itself: route.js).
import { state } from "../models/state.js";
import { report } from "../models/problems.js";
import { hideSheet, toast } from "../views/components/sheet.js";
import { editor } from "../views/composer/elements.js";
import { $, $$ } from "../views/dom.js";
import { app, searchInput } from "../views/elements.js";
import { computer } from "../views/media-queries.js";
import { renderBlockOptions, renderDatesToggle, renderTextSizeOptions, renderThemeOptions } from "../views/settings/display.js";
import { renderProfile } from "../views/settings/profile.js";
import { renderReminders } from "../views/settings/reminders.js";
import { closeCanvas, openCanvas } from "./canvas/index.js";
import { leaveEditor, parkTabEdit } from "./composer/composer.js";
import { closeReader, openReader } from "./reader/index.js";
import { renderData } from "./settings/data-page.js";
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
import { orbitOn, readOrbitOn } from "../models/orbit-on.js";
import { syncDoor } from "../views/door.js";
import { restoreIndexPlace } from "../views/pane-workspace.js";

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
	orbit: "settings",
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

// An Index's page is one page for every Index: index/<id> opens "index/detail".
const pageOf = (p) => (p.startsWith("index/") ? "index/detail" : p);
const parentOf = (p) => (p.startsWith("index/") ? "index" : PARENT[p]);

/** Which view a route shows. A settings page, the editor, or a card opens over the current view. */
function viewOf(path) {
	if (path === "home") return "home";
	if (path === "cards") return "cards";
	if (path === "canvas" || path.startsWith("canvas/")) return "canvas";
	return "";
}

/**
 * Puts a view in front at once (the route follows): Home's doorway, the
 * cards or the canvas. The others stay as they were, hidden, so
 * coming back finds them where they were left. Cards is drawn the first time.
 */
export function showView(view) {
	app.classList.toggle("app--door", view === "home");
	app.classList.toggle("app--cards", view === "cards");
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
// The place last drawn, so only a move to another one closes the phone's drawer.
let drawnPath = "";
async function openRoute({ refresh = false } = {}) {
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

let pageFocus = 0;
let orbitChat = null; // Orbit's chat, once it was opened (loaded then)
/** Orbit's chat on its own page; with Orbit off, the page that turns it on. */
async function openOrbitChat() {
	try {
		if (!orbitOn() && !(await readOrbitOn())) return go("orbit", { replace: true });
		orbitChat = await import("./orbit/chat.js");
		if (parseHash().path === "chat") await orbitChat.openPage(pages.find((el) => el.dataset.page === "chat"));
	} catch (e) {
		report("Orbit's chat could not open", e, { part: "App" });
		toast("Orbit needs the internet the first time");
	}
}
async function drawRoute(generation = routeGeneration, refresh = false) {
	const { path, from } = parseHash();
	// Boxes became Indexes (models/indexes.js: mergeShelves): an old link or a
	// saved tab that points to the Shelf, or to a box, opens the Index the box became.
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
	// A page opened from Home, Cards or Canvas keeps that view under it.
	const view = viewOf(workspace);
	const onTab = path === "editor" || view !== "";
	if (view) showView(view);
	else syncDoor();
	// Back on the cards: which ones belong in the page is judged again (it waits behind other views).
	if (view === "cards") scheduleWindow();
	// The side panel lights where you are; a phone's drawer closes on the way.
	// The Notepad is its own place: New Card lights while it is open.
	markSide(path);
	// Not on the first drawing, nor when a sync draws the same place again: a
	// drawer opened while the app was still starting closed by itself.
	if (drawnPath && drawnPath !== path) setDrawer(false);
	drawnPath = path;
	pageBackdrop.classList.toggle("page-backdrop--visible", !onTab && !readingId);
	const profile = pages.find((el) => el.dataset.page === "profile");
	const useEl = profile.querySelector("[data-back-icon]");
	useEl.setAttribute("href", from === "home" ? "#i-x" : "#i-arrow-left");
	profile.querySelector("[data-back]").setAttribute("aria-label", from === "home" ? "Close" : "Back");

	if (onCanvas) openCanvas(path.slice(7));
	else closeCanvas();
	if (path === "chat") openOrbitChat();
	else orbitChat?.leavePage();
	if (path === "trash") renderTrash();
	else closeTrash();
	if (path === "debug") renderDebug();
	else closeDebug();
	// Indexes: loaded when first opened, with their styles (controllers/indexes.js).
	if (workspace === "index" || workspace.startsWith("index/")) {
		import("./indexes.js").then((m) => {
			const opened = m.openIndexPage(workspace);
			restoreIndexPlace(workspace); // back in focus from another pane
			return opened;
		});
	}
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
	if (path === "orbit") import("./settings/orbit.js").then((m) => m.openOrbitPage()).catch((e) => { report("The Orbit page could not open", e, { level: "warn", part: "App" }); toast("Orbit needs the internet the first time"); });
	// Loaded when first opened: few people make keys, and home shouldn't wait for it.
	if (path === "extensions" || path === "extensions/connect") import("./settings/extensions.js").then((m) => m.openExtensions(path));
	if (path === "profile/logout") resetLogout();
	if (path === "profile/delete") resetDeleteConfirm();
	clearTimeout(pageFocus);
	if (!onTab && !readingId) {
		const current = pages.find((el) => el.dataset.page === pageOf(path));
		// Never out from under someone already typing in it, nor to a page since left (an Index's list stays open under it).
		if (current && path !== "profile/name") pageFocus = setTimeout(() => current.contains(document.activeElement) || current.focus({ preventScroll: true }), 500);
	} else {
		hideSheet(true);
	}
}

export function initRouter() {
	initRoute(openRoute);
	computer.addEventListener("change", () => {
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
			goBack(parentOf(parseHash().path));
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
	pageBackdrop.addEventListener("click", () => goBack());
	// The avatar (the side panel's, Home's, the cards' bar) opens the quick settings menu.
	$$("[data-open-profile]").forEach((btn) => btn.addEventListener("click", () => openQuickSettings(btn)));
}
