// Keep recording from startup; the Debug page and report UI load only on demand.
import { db, onWritingChange } from "../models/db.js";
import { shortId } from "../models/note-links.js";
import { state } from "../models/state.js";
import { alert, log, metric, sessionId } from "../models/telemetry.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { columnCount } from "../views/thread/masonry.js";
import { initFreezeWatch } from "./freeze-watch.js";
import { initWebVitals } from "./web-vitals.js";

export const debugFacts = { storage: null, safetyCount: null, freezeDetail: false };
const FREEZE_COUNT = 5;
const FREEZE_WINDOW_MS = 60 * 1000;
const slowTimes = [];
const seenTasks = new Set();
const round = (v, d = 0) => Number(v.toFixed(d));

export function browser() {
	const ua = navigator.userAgent;
	const m = /Edg\/([\d.]+)/.exec(ua) || /OPR\/([\d.]+)/.exec(ua) || /Firefox\/([\d.]+)/.exec(ua) || /Chrome\/([\d.]+)/.exec(ua) || /Version\/([\d.]+).*Safari/.exec(ua);
	const name = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Unknown";
	return m ? `${name} ${m[1].split(".").slice(0, 3).join(".")}` : name;
}

export function platform() {
	const p = navigator.userAgentData?.platform;
	if (p) return p;
	const ua = navigator.userAgent;
	return /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown";
}
let page = null;
let loading = null;
let open = false;
function loadPage() {
	if (!loading) {
		loading = import("./debug-page.js").then((m) => {
			m.initDebugPage();
			page = m;
			return m;
		}).catch(() => {
			loading = null;
			log("Debug", "Couldn't load the Debug page", { level: "warn" });
			toast("Couldn't open Debug. Please try again");
			return null;
		});
	}
	return loading;
}

export async function renderDebug() {
	open = true;
	const m = await loadPage();
	if (open) m?.renderDebug();
}

export function closeDebug() {
	open = false;
	page?.closeDebug();
}

export async function copyReport() {
	return (await loadPage())?.copyReport() || false;
}

/** What's worth noticing about the app's state; a change is logged as [State]. */
function snapshot() {
	return {
		cards: state.notes.length,
		trash: state.trash.length,
		boxes: state.boxes.length,
		"drive backup": state.driveBackup ? "on" : "off",
		"waiting to upload": state.pendingBackup ? "yes" : "no",
		offline: state.offline ? "yes" : "no",
		"sync stuck": state.syncStuck ? "yes" : "no",
		theme: state.theme,
		"text size": state.textSize,
		columns: state.columns,
		"show dates": state.showDates ? "yes" : "no",
	};
}

function watchState() {
	let prev = snapshot();
	setInterval(() => {
		const next = snapshot();
		for (const k of Object.keys(next)) if (next[k] !== prev[k]) log("State", `${k}: ${prev[k]} → ${next[k]}`);
		prev = next;
	}, 1500);
}

function sample() {
	const mem = performance.memory;
	if (mem) metric("Heap MB", mem.usedJSHeapSize / 1e6);
	metric("DOM nodes", document.getElementsByTagName("*").length);
}

async function checkStorage() {
	const est = await navigator.storage?.estimate?.().catch(() => null);
	if (!est || !est.quota) return;
	debugFacts.storage = est;
	const pct = est.usage / est.quota;
	if (pct > 0.8) alert("warning", "Storage is almost full", `${round(pct * 100)}% of this browser's space for the app is used`);
}

// How long after the page starts a long task still counts as the app opening.
const OPENING_MS = 3000;

/** Where each card's writing goes: every change logged with what made it; writing removed without a mark is an alert. */
function watchWriting() {
	const refresh = () => db.safetyCount().then((c) => (debugFacts.safetyCount = c)).catch(() => {});
	refresh();
	onWritingChange((e) => {
		const n = state.notes.find((x) => x.id === e.id);
		const card = n ? shortId(n) : e.id.slice(0, 6);
		const move = `${e.before.pages}→${e.after.pages} pages, ${e.before.chars}→${e.after.chars} characters`;
		if (e.lost.any) {
			log("Data guard", `Writing removed from card ${card} by ${e.source} (${move}). A copy was kept.`, { level: "warn" });
			alert("warning", "Writing was removed from a card", `Card ${card}, by ${e.source}. A copy was kept: open the card, then the notes' ⋯ menu > Earlier copies.`);
		} else log("Data guard", `Card ${card}: notes saved by ${e.source} (${move})`, { level: "routine" });
		refresh();
	});
}

export function initDebug() {
	watchWriting();
	debugFacts.freezeDetail = initFreezeWatch({ sessionId, openingMs: OPENING_MS });
	initWebVitals();
	log("App", `Started · ${browser()} on ${platform()} · ${innerWidth}x${innerHeight}`);
	window.addEventListener("focus", () => log("App", "focused", { level: "routine" }));
	window.addEventListener("blur", () => log("App", "blurred", { level: "routine" }));
	document.addEventListener("visibilitychange", () => log("App", document.hidden ? "hidden" : "visible", { level: "routine" }));
	window.addEventListener("online", () => log("Network", "Back online", { level: "routine" }));
	window.addEventListener("offline", () => log("Network", "The browser says there is no internet", { level: "warn" }));
	let resizeTimer = 0;
	window.addEventListener("resize", () => {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => log("Viewport", `${innerWidth}x${innerHeight} · ${columnCount()} columns`, { level: "routine" }), 300);
	});
	// Long tasks freeze the page; the browser reports them (Chromium only).
	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) {
				metric("Long task ms", e.duration);
				if (e.duration <= 300 || seenTasks.has(e.startTime)) continue;
				seenTasks.add(e.startTime);
				if (seenTasks.size > 200) seenTasks.delete(seenTasks.values().next().value);
				// The first seconds are the app starting (its code and styles
				// loading), which every open has: noted, not a warning.
				if (e.startTime < OPENING_MS) {
					log("App", `Opening took ${Math.round(e.duration)}ms in one go`);
					continue;
				}
				// One slow moment is routine; several in a minute are a problem worth an alert.
				log("App", `A task took ${Math.round(e.duration)}ms`, { level: "routine" });
				const now = Date.now();
				slowTimes.push(now);
				while (slowTimes.length && now - slowTimes[0] > FREEZE_WINDOW_MS) slowTimes.shift();
				if (slowTimes.length >= FREEZE_COUNT) alert("warning", "The page froze several times", `${slowTimes.length} slow moments in the last minute. See the Freezes tab for why`);
			}
		}).observe({ type: "longtask", buffered: true });
	} catch (_) {}
	watchState();
	sample();
	setInterval(() => !document.hidden && sample(), 5000);
	setTimeout(checkStorage, 8000);
	setInterval(checkStorage, 5 * 60 * 1000);

	$("#report-problem").addEventListener("click", async () => (await loadPage())?.reportProblem());
}
