// Why the page froze, for the Debug page's Freezes tab (controllers/debug.js).
//
// A freeze is a moment the page couldn't answer a tap or draw a frame. For
// each one this keeps what is known about it, and a guess at its cause in
// plain words:
//   - Chromium's Long Animation Frames say which code ran, what started it
//     (a tap, a timer, an image loading…), and how long went to placing and
//     drawing the page, or to "forced layout" (code reading sizes right after
//     changing the page, which makes the browser lay it out again and again);
//   - in other browsers, a timer that should tick every 250ms and comes late
//     says the page was stuck that long, with less detail;
//   - with both: what the person had just done, the page they were on, the
//     app's jobs still running (a sync, drawing the cards) and the log lines
//     just before it, how many elements the page had, and memory.
// A freeze that never ended (the tab was closed or crashed while stuck)
// can't be seen from inside: the page leaves a note every second, and the
// next visit finds the note was never closed, and says so.
//
// Like the rest of the Debug page it never keeps a note's text: only names
// of app parts, element tags and ids, timings and counts.
import { alert, log, logs, metric, traces } from "../models/telemetry.js";

const MAX_FREEZES = 50;
/** A frame this long or longer is a freeze worth keeping (ms). */
const FREEZE_MS = 200;
/** A frame this long is an alert on its own (ms). */
const BAD_FREEZE_MS = 1000;
const HEARTBEAT_KEY = "sy-debug-heartbeat";

/** Every freeze this visit, oldest first. */
export const freezes = [];
/** What the last visit left behind, when it ended while stuck (or crashed). */
export let lastVisitStuck = null;

let lastAction = null; // { t, type, target }

const now = () => Date.now();
const basename = (url) => {
	if (!url) return "";
	try {
		const u = new URL(url, location.href);
		return u.origin === location.origin ? u.pathname.split("/").pop() || u.pathname : u.host;
	} catch (_) {
		return String(url).slice(0, 60);
	}
};

/** A short, text-free name for an element: its tag, id, first classes and label. */
function describe(el) {
	if (!el || el.nodeType !== 1) return el === window ? "the window" : el === document ? "the page" : "";
	let s = el.tagName.toLowerCase();
	if (el.id) s += `#${el.id}`;
	const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
	if (cls.length) s += `.${cls.join(".")}`;
	// A label inside a card, the reader or the editor could hold a note's words: left out there.
	const private_ = el.closest?.(".tile, .card, .reader, .pm-editor, .ProseMirror, input, textarea");
	const label = private_ ? "" : el.getAttribute("aria-label") || el.getAttribute("title") || "";
	if (label) s += ` "${label.slice(0, 40)}"`;
	// A card is named by its kind of tile, never its words.
	const tile = el.closest?.(".tile, [data-tab-path], [data-page]");
	if (tile && tile !== el) s += ` in ${tile.dataset.tabPath ? `the ${tile.dataset.tabPath} tab` : tile.dataset.page ? `the ${tile.dataset.page} page` : "a card"}`;
	return s;
}

function route() {
	return (location.hash || "#/").replace(/^#\/?/, "") || "home";
}

/** How a script was started, in plain words. */
function invokerWords(s) {
	const inv = s.invoker || "";
	switch (s.invokerType) {
		case "event-listener":
			return `an event (${inv})`;
		case "user-callback":
			return /requestAnimationFrame/.test(inv) ? "drawing a frame (requestAnimationFrame)" : /setTimeout|setInterval/.test(inv) ? `a timer (${inv})` : /ResizeObserver/.test(inv) ? "a size change (ResizeObserver)" : /IntersectionObserver/.test(inv) ? "scrolling into view (IntersectionObserver)" : `a callback (${inv})`;
		case "resolve-promise":
		case "reject-promise":
			return `a promise finishing (${inv})`;
		case "classic-script":
		case "module-script":
			return "the app's code loading";
		default:
			return inv || "the browser";
	}
}

/**
 * The likeliest reason, from what the browser said: { cause, why }. `cause`
 * is a short label (it groups freezes), `why` explains it in plain words.
 */
function guessCause(f) {
	const scripts = f.scripts || [];
	const top = scripts[0];
	const forced = scripts.reduce((a, s) => a + (s.forced || 0), 0);
	const domHeavy = f.domNodes > 6000;
	if (f.startedWithinOpening) return { cause: "Opening", why: "The app was still starting (its code and styles loading). Every open has this; it only matters if it is very long." };
	if (forced >= Math.max(80, f.duration * 0.3)) {
		return { cause: "Forced layout", why: `Code changed the page and then read sizes from it straight away, ${Math.round(forced)}ms in all, so the browser had to place everything again and again${top ? `, mostly in ${top.where}` : ""}. Fix: read every size first, then change the page.` };
	}
	if (f.render >= Math.max(100, f.duration * 0.5)) {
		return { cause: "Drawing the page", why: `The browser spent ${Math.round(f.render)}ms placing and painting the page${domHeavy ? `, which has ${f.domNodes.toLocaleString()} elements (a lot)` : ""}. Many big cards or pictures, or a change to every card at once, does this.` };
	}
	if (top && top.duration >= f.duration * 0.4) {
		return { cause: "Slow code", why: `Code ran for ${Math.round(top.duration)}ms in one go: ${top.where}, started by ${top.started}.` };
	}
	if (scripts.length > 3) return { cause: "Many small jobs", why: `${scripts.length} pieces of code ran in the same frame, none long alone but too much together.` };
	if (f.kind === "stall") {
		const job = f.running[0];
		return { cause: "Page stuck", why: `The page didn't answer for ${Math.round(f.duration)}ms.${job ? ` "${job}" was running.` : ""}${f.recent.length ? " See the log lines just before it." : ""} This browser doesn't say which code, but Chrome or Edge do.` };
	}
	if (domHeavy) return { cause: "Big page", why: `The page has ${f.domNodes.toLocaleString()} elements, so every change to it is slow.` };
	return { cause: "Unknown", why: "The browser didn't say which code. Pictures decoding or memory being cleaned up (garbage collection) can do this." };
}

function record(f) {
	f.t = f.t || now();
	f.route = route();
	f.domNodes = document.getElementsByTagName("*").length;
	f.heapMB = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null;
	// What the page was holding: pictures, and animations that make the browser draw every frame.
	f.images = document.images.length;
	f.animations = document.getAnimations ? document.getAnimations().filter((a) => a.playState === "running").length : null;
	f.action = lastAction && f.t - lastAction.t < 5000 ? { ...lastAction, ago: Math.max(0, f.t - Math.round(f.duration) - lastAction.t) } : null;
	f.running = traces.filter((tr) => !tr.end).map((tr) => tr.name);
	// What the app said in the 2 seconds before it froze (routine lines too: they hold the timings).
	const from = f.t - f.duration - 2000;
	f.recent = logs
		.filter((l) => l.t >= from && l.t <= f.t && l.tag !== "Freeze")
		.slice(-6)
		.map((l) => `[${l.tag}] ${l.msg}`);
	Object.assign(f, guessCause(f));
	freezes.push(f);
	if (freezes.length > MAX_FREEZES) freezes.splice(0, freezes.length - MAX_FREEZES);
	const ms = Math.round(f.duration);
	metric("Freeze ms", ms);
	if (f.cause === "Opening") return;
	log("Freeze", `${ms}ms on ${f.route}: ${f.cause}${f.action ? ` · after ${f.action.type} on ${f.action.target}` : ""}`, { level: ms >= BAD_FREEZE_MS ? "warn" : "routine" });
	if (ms >= BAD_FREEZE_MS) alert("warning", `The page froze for ${(ms / 1000).toFixed(1)}s`, `${f.cause}: ${f.why}`);
}

// ── Chromium: Long Animation Frames ─────────────────────────────────────────
function watchFrames(openingMs) {
	if (!PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return false;
	new PerformanceObserver((list) => {
		for (const e of list.getEntries()) {
			if (e.duration < FREEZE_MS) continue;
			const end = e.startTime + e.duration;
			const render = e.renderStart ? end - e.renderStart : 0;
			const scripts = (e.scripts || [])
				.map((s) => ({
					duration: s.duration,
					forced: s.forcedStyleAndLayoutDuration || 0,
					where: `${s.sourceFunctionName || "(anonymous)"} in ${basename(s.sourceURL) || "(inline)"}${s.sourceCharPosition > 0 ? `:${s.sourceCharPosition}` : ""}`,
					started: invokerWords(s),
				}))
				.sort((a, b) => b.duration - a.duration)
				.slice(0, 5);
			record({
				kind: "frame",
				t: performance.timeOrigin + end,
				duration: e.duration,
				blocking: e.blockingDuration || 0,
				render,
				startedWithinOpening: e.startTime < openingMs,
				scripts,
			});
		}
	}).observe({ type: "long-animation-frame", buffered: true });
	return true;
}

// ── Other browsers: a timer that comes late ─────────────────────────────────
function watchStalls() {
	const TICK = 250;
	let last = performance.now();
	setInterval(() => {
		const t = performance.now();
		const late = t - last - TICK;
		last = t;
		// A hidden tab's timers are slowed on purpose: not a freeze.
		if (document.hidden || late < FREEZE_MS) return;
		record({ kind: "stall", t: now(), duration: late, blocking: late, render: 0, scripts: [], startedWithinOpening: performance.now() < 3000 });
	}, TICK);
	document.addEventListener("visibilitychange", () => (last = performance.now()));
}

// ── Slow answers to a tap or key (Event Timing) ─────────────────────────────
function watchSlowInput() {
	if (!PerformanceObserver.supportedEntryTypes?.includes("event")) return;
	new PerformanceObserver((list) => {
		for (const e of list.getEntries()) {
			if (e.duration < 300 || !e.interactionId) continue;
			metric("Tap answer ms", e.duration);
			log("Freeze", `A ${e.name} took ${Math.round(e.duration)}ms to show its answer (waiting ${Math.round(e.processingStart - e.startTime)}ms, code ${Math.round(e.processingEnd - e.processingStart)}ms, drawing ${Math.round(e.startTime + e.duration - e.processingEnd)}ms) on ${describe(e.target) || "the page"}`, { level: e.duration >= 800 ? "warn" : "routine" });
		}
	}).observe({ type: "event", durationThreshold: 104, buffered: true });
}

// ── A freeze that never ended: noticed on the next visit ────────────────────
function watchHeartbeat(sessionId) {
	let prev = null;
	try {
		prev = JSON.parse(localStorage.getItem(HEARTBEAT_KEY) || "null");
	} catch (_) {}
	// Not closed properly, while on screen, and recent: it was likely stuck (or crashed).
	if (prev && !prev.closed && !prev.hidden && now() - prev.t < 24 * 3600 * 1000) {
		lastVisitStuck = prev;
		alert("warning", "The last visit may have frozen", `It stopped on ${prev.route}${prev.action ? ` after ${prev.action.type} on ${prev.action.target}` : ""}, ${Math.round((now() - prev.t) / 60000)} min ago, without closing. Its last words: ${prev.recent?.slice(-1)[0] || "none"}`);
	}
	const beat = (extra = {}) => {
		try {
			localStorage.setItem(HEARTBEAT_KEY, JSON.stringify({ session: sessionId, t: now(), route: route(), hidden: document.hidden, closed: false, action: lastAction, running: traces.filter((tr) => !tr.end).map((tr) => tr.name), recent: logs.slice(-3).map((l) => `[${l.tag}] ${l.msg}`), ...extra }));
		} catch (_) {}
	};
	beat();
	setInterval(beat, 1000);
	document.addEventListener("visibilitychange", () => beat());
	window.addEventListener("pagehide", () => beat({ closed: true }));
}

/** What the person last did (kind of event and on what), never what they typed. */
function watchActions() {
	const note = (e) => {
		lastAction = { t: now(), type: e.type === "pointerdown" ? "a tap" : e.type === "keydown" ? `the ${e.key.length === 1 ? "typing" : e.key} key` : e.type, target: describe(e.target) || "the page" };
	};
	for (const type of ["pointerdown", "keydown", "wheel", "hashchange"]) window.addEventListener(type, type === "hashchange" ? () => (lastAction = { t: now(), type: "opening a page", target: route() }) : note, { capture: true, passive: true });
}

/** Starts watching. Returns whether the browser says which code froze it. */
export function initFreezeWatch({ sessionId, openingMs }) {
	watchActions();
	let detailed = false;
	try {
		detailed = watchFrames(openingMs);
	} catch (_) {}
	if (!detailed) watchStalls();
	try {
		watchSlowInput();
	} catch (_) {}
	watchHeartbeat(sessionId);
	return detailed;
}

/** Freezes for the copied report: no note text, only what's kept here. */
export function freezeReport() {
	return { lastVisitStuck, freezes: freezes.slice(-20).map((f) => ({ ...f, t: new Date(f.t).toISOString(), duration: Math.round(f.duration), render: Math.round(f.render), blocking: Math.round(f.blocking) })) };
}
