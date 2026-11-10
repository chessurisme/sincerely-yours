// The Debug page (#/debug): type "/debug" in the search to open it.
// It shows this device and build, then what the app is doing right now:
// logs, trends, traces, what is changing, alerts and service goals (SLOs).
// Everything comes from models/telemetry.js and stays on this device. It never
// shows a note's text: only counts, timings, kinds of card and short ids.
import { TYPE_LABEL } from "../models/card-types.js";
import { db, onWritingChange } from "../models/db.js";
import { shortId } from "../models/note-links.js";
import { cardType, cardTypeCounts } from "../models/note.js";
import { pictureSources } from "../models/space.js";
import { state } from "../models/state.js";
import { isUnsynced } from "../models/sync-status.js";
import { ackAlerts, alert, alerts, log, logs, metric, metrics, onTelemetry, report, sessionId, SLOS, sloStatus, startedAt, stats, traces } from "../models/telemetry.js";
import { daysLeft } from "../models/trash.js";
import { deviceId } from "../models/usage-share.js";
import { escapeHTML } from "../utils/html.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { CARD_GAP, columnCount, gridWidth } from "../views/thread/masonry.js";
import { errorLog } from "./error-log.js";
import { freezeReport, freezes, initFreezeWatch, lastVisitStuck } from "./freeze-watch.js";
import { initWebVitals, rating, VITALS, vitals } from "./web-vitals.js";

const root = $("#debug-root");
const TABS = [
	{ id: "logs", label: "Logs" },
	{ id: "trends", label: "Trends" },
	{ id: "vitals", label: "Vitals" },
	{ id: "freezes", label: "Freezes" },
	{ id: "traces", label: "Traces" },
	{ id: "changes", label: "Changes" },
	{ id: "alerts", label: "Alerts" },
	{ id: "slos", label: "SLOs" },
];
const view = { tab: "logs", level: "all", cid: "", find: "", paused: false, routine: false };
// Long tasks: several in a minute make one alert; each one is logged as routine.
const FREEZE_COUNT = 5;
const FREEZE_WINDOW_MS = 60 * 1000;
const slowTimes = [];
const seenTasks = new Set();
let isOpen = false;
let device = "";
let lastBackupAt = "";
let storage = null;
let safetyCount = null; // { cards, copies } kept in the safety store (models/db.js)
let paintTimer = 0;
let freezeDetail = false; // whether this browser says which code froze the page

// ── Little helpers ─────────────────────────────────────────────────────────

const esc = (v) => escapeHTML(String(v ?? ""));
const time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const round = (v, d = 0) => (Number.isFinite(v) ? Number(v.toFixed(d)) : 0);
const bytes = (n) => (n >= 1e9 ? `${round(n / 1e9, 1)} GB` : n >= 1e6 ? `${round(n / 1e6, 1)} MB` : n >= 1e3 ? `${round(n / 1e3)} KB` : `${n || 0} B`);

function ago(t) {
	if (!t) return "never";
	const s = Math.max(0, Math.round((Date.now() - (typeof t === "number" ? t : Date.parse(t))) / 1000));
	if (s < 60) return `${s} second${s === 1 ? "" : "s"} ago`;
	const m = Math.round(s / 60);
	if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
	const h = Math.round(m / 60);
	return h < 48 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}

function uptime() {
	const s = Math.round((Date.now() - startedAt) / 1000);
	return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function browser() {
	const ua = navigator.userAgent;
	const m = /Edg\/([\d.]+)/.exec(ua) || /OPR\/([\d.]+)/.exec(ua) || /Firefox\/([\d.]+)/.exec(ua) || /Chrome\/([\d.]+)/.exec(ua) || /Version\/([\d.]+).*Safari/.exec(ua);
	const name = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Unknown";
	return m ? `${name} ${m[1].split(".").slice(0, 3).join(".")}` : name;
}

function platform() {
	const p = navigator.userAgentData?.platform;
	if (p) return p;
	const ua = navigator.userAgent;
	return /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown";
}

function syncLabel() {
	if (!state.driveBackup) return "Off";
	if (state.needsSignIn) return "Needs sign-in";
	if (state.offline) return "Offline, waiting";
	if (state.syncStuck) return "Stuck, will retry";
	return state.pendingBackup ? "Changes waiting to upload" : "Up to date";
}

// ── Sparkline: one line, its title names it; hover shows the value ─────────

const series = new Map(); // id -> points, for the hover tip
function sparkline(id, points, { unit = "", w = 220, h = 44 } = {}) {
	series.set(id, { points, unit });
	if (points.length < 2) return `<div class="debug-spark debug-spark--empty" style="height:${h}px">Waiting for data…</div>`;
	const vals = points.map((p) => p.v);
	const max = Math.max(...vals) || 1;
	const min = Math.min(0, ...vals);
	const x = (i) => (i / (points.length - 1)) * (w - 4) + 2;
	const y = (v) => h - 3 - ((v - min) / (max - min || 1)) * (h - 8);
	const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
	const area = `${d}L${x(points.length - 1).toFixed(1)},${h}L${x(0).toFixed(1)},${h}Z`;
	const last = points[points.length - 1];
	return `<svg class="debug-spark" data-series="${id}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Trend, last value ${round(last.v, 1)}${unit}">
		<path class="debug-spark__area" d="${area}"/><path class="debug-spark__line" d="${d}" vector-effect="non-scaling-stroke"/>
		<circle class="debug-spark__dot" cx="${x(points.length - 1)}" cy="${y(last.v)}" r="3"/>
		<line class="debug-spark__cross" x1="0" x2="0" y1="0" y2="${h}" vector-effect="non-scaling-stroke" hidden/></svg>`;
}

function onSparkHover(e) {
	const svg = e.target.closest?.(".debug-spark[data-series]");
	const tip = $("#debug-tip");
	if (!svg || !tip) {
		if (tip) tip.hidden = true;
		root.querySelectorAll(".debug-spark__cross").forEach((l) => l.setAttribute("hidden", ""));
		return;
	}
	const s = series.get(svg.dataset.series);
	if (!s || s.points.length < 2) return;
	const r = svg.getBoundingClientRect();
	const i = Math.max(0, Math.min(s.points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (s.points.length - 1))));
	const p = s.points[i];
	const vb = svg.viewBox.baseVal;
	const cross = svg.querySelector(".debug-spark__cross");
	const cx = (i / (s.points.length - 1)) * (vb.width - 4) + 2;
	cross.setAttribute("x1", cx);
	cross.setAttribute("x2", cx);
	cross.removeAttribute("hidden");
	tip.hidden = false;
	tip.textContent = `${round(p.v, 1)}${s.unit} · ${time(p.t)}`;
	const rootBox = root.getBoundingClientRect();
	tip.style.left = `${Math.min(rootBox.width - 140, Math.max(0, e.clientX - rootBox.left - 60))}px`;
	tip.style.top = `${r.top - rootBox.top - 30}px`;
}

// ── The parts of the page ────────────────────────────────────────────────

const openAlerts = () => alerts.filter((a) => !a.ack);

function health() {
	const open = openAlerts();
	const errors = logs.filter((l) => l.level === "error").length;
	const worst = open.some((a) => a.level === "critical") ? "critical" : open.length ? "warning" : "good";
	const word = { good: "Healthy", warning: "Needs a look", critical: "Something is wrong" }[worst];
	const icon = { good: "i-check", warning: "i-info", critical: "i-x" }[worst];
	return `<div class="debug-health debug-health--${worst}" role="status">
		<span class="debug-health__dot" aria-hidden="true"></span>
		<svg class="icon icon--16" aria-hidden="true"><use href="#${icon}"/></svg>
		<strong>${word}</strong>
		<span>${open.length} open alert${open.length === 1 ? "" : "s"}</span>
		<span class="debug-health__sep" aria-hidden="true">·</span>
		<span>${errors} error${errors === 1 ? "" : "s"} this visit</span>
		<span class="debug-health__sep" aria-hidden="true">·</span>
		<span>session <code>${sessionId}</code></span>
		<span class="debug-health__sep" aria-hidden="true">·</span>
		<span>up ${uptime()}</span>
	</div>`;
}

/** Each kind of card with how many there are, most first: { Article: 120, Note: 80, … }. */
function cardKinds() {
	const out = {};
	for (const [type, count] of cardTypeCounts(state.notes)) {
		const kind = TYPE_LABEL[type] || "Note";
		out[kind] = (out[kind] || 0) + count;
	}
	return out;
}

/**
 * The pictures kept inside the cards' own text (pasted or added ones, as
 * data: links): how many, and how much of the page's memory they hold. A
 * picture kept as a file or shown from a link isn't counted here.
 */
function picturesInCards() {
	let count = 0;
	let chars = 0;
	let biggest = 0;
	for (const n of state.notes) {
		for (const src of pictureSources(n)) {
			if (!src.startsWith("data:")) continue;
			count++;
			chars += src.length;
			biggest = Math.max(biggest, src.length);
		}
	}
	return { count, totalMB: round(chars / 1e6, 1), biggestMB: round(biggest / 1e6, 2) };
}

function info() {
	const { version, commit, builtAt } = __APP_VERSION__;
	const mem = performance.memory;
	const conn = navigator.connection;
	const rows = [
		["account id", device || "…"],
		["ui version", `${version}${commit ? ` · ${commit}` : ""}`],
		["built", new Date(builtAt).toLocaleString()],
		["browser", browser()],
		["platform", platform()],
		["environment", import.meta.env.DEV ? "Development" : "Production"],
		["viewport", `${innerWidth}x${innerHeight} @${round(devicePixelRatio, 2)}x`],
		["grid", `Columns=${columnCount()} | Width=${gridWidth()} | Gap=${CARD_GAP}`],
		["network", `${navigator.onLine && !state.offline ? "Online" : "Offline"}${conn?.effectiveType ? ` · ${conn.effectiveType}` : ""}`],
		["service worker", navigator.serviceWorker?.controller ? "Active" : "Not running"],
		["drive sync", syncLabel()],
		["synced", lastBackupAt ? `${ago(lastBackupAt)} | ${Date.parse(lastBackupAt) * 1e6}` : "never"],
		["cards", `${state.notes.length} on notes · ${state.trash.length} in trash · ${state.boxes.length} boxes`],
		["card types", Object.entries(cardKinds()).map(([kind, count]) => `${kind} ${count}`).join(" · ") || "none yet"],
		["storage", storage ? `${bytes(storage.usage)} of ${bytes(storage.quota)} (${round((storage.usage / storage.quota) * 100, 1)}%)` : "…"],
		["memory", mem ? `${bytes(mem.usedJSHeapSize)} of ${bytes(mem.jsHeapSizeLimit)}` : "Not shown by this browser"],
	];
	return `<dl class="debug-info">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
}

function kpis() {
	const draw = stats(metrics.get("Thread draw ms"));
	const search = stats(metrics.get("Search ms"));
	const syncs = metrics.get("Sync ok") || [];
	const syncRate = syncs.length ? (syncs.filter((p) => p.v === 1).length / syncs.length) * 100 : null;
	const heap = metrics.get("Heap MB") || [];
	const tiles = [
		{ id: "k-draw", label: "Cards draw (p95)", value: `${round(draw.p95)}ms`, pts: metrics.get("Thread draw ms") || [], unit: "ms" },
		{ id: "k-search", label: "Search (p95)", value: `${round(search.p95)}ms`, pts: metrics.get("Search ms") || [], unit: "ms" },
		{ id: "k-sync", label: "Sync success", value: syncRate == null ? "—" : `${round(syncRate)}%`, pts: metrics.get("Sync ms") || [], unit: "ms" },
		{ id: "k-mem", label: "Memory used", value: heap.length ? `${round(heap[heap.length - 1].v)} MB` : "—", pts: heap, unit: " MB" },
	];
	return `<div class="debug-kpis">${tiles
		.map(
			(t) => `<div class="debug-kpi"><span class="debug-kpi__label">${esc(t.label)}</span><span class="debug-kpi__value">${esc(t.value)}</span>${sparkline(t.id, t.pts.slice(-40), { unit: t.unit, w: 160, h: 32 })}</div>`,
		)
		.join("")}</div>`;
}

function tabsHTML() {
	return `<div class="debug-tabs" role="tablist" aria-label="Debug views">${TABS.map(
		(t) => `<button class="debug-tab" type="button" role="tab" data-debug-tab="${t.id}">${t.label}<span class="debug-tab__count${t.id === "alerts" ? " debug-tab__count--alert" : ""}" hidden></span></button>`,
	).join("")}</div>`;
}

/** The tabs stay put (so a row swiped sideways keeps its place); only which is on and the counts change. */
function paintTabs(bar) {
	const badge = { logs: logs.length, freezes: freezes.filter((f) => f.cause !== "Opening").length, traces: traces.length, alerts: openAlerts().length };
	bar.querySelectorAll("[data-debug-tab]").forEach((b) => {
		const id = b.dataset.debugTab;
		const on = view.tab === id;
		b.classList.toggle("debug-tab--on", on);
		b.setAttribute("aria-selected", String(on));
		const c = b.querySelector(".debug-tab__count");
		const text = badge[id] ? String(badge[id]) : "";
		if (c.textContent !== text) c.textContent = text;
		c.hidden = !text;
	});
}

const logMatches = () => {
	const find = view.find.toLowerCase();
	// Routine lines (focus, sync checks, drawing times) stay out of "All" unless asked for.
	return logs.filter((l) => (view.level === "all" ? view.routine || l.level !== "routine" : l.level === view.level) && (!view.cid || l.cid === view.cid) && (!find || `${l.tag} ${l.msg}`.toLowerCase().includes(find))).slice(-LOG_ROWS);
};
const LOG_ROWS = 300;

function logRow(l) {
	return `<div class="debug-log__row debug-log__row--${l.level}"><span class="debug-log__time">${time(l.t)}</span><span class="debug-log__msg"><b>[${esc(l.tag)}]</b> ${esc(l.msg)}</span>${l.cid ? `<button class="debug-cid" type="button" data-debug-cid="${esc(l.cid)}" title="Show only this job">${esc(l.cid)}</button>` : ""}</div>`;
}

function logTools() {
	const levels = ["all", "info", "warn", "error"]
		.map((lv) => `<button class="debug-chip${view.level === lv ? " debug-chip--on" : ""}" type="button" data-debug-level="${lv}">${lv === "all" ? "All" : lv[0].toUpperCase() + lv.slice(1)}</button>`)
		.join("");
	const routine = `<button class="debug-chip${view.routine ? " debug-chip--on" : ""}" type="button" data-debug-act="routine" aria-pressed="${view.routine}">Routine</button>`;
	return `<div class="debug-tools">
		${levels}
		${routine}
		<input class="debug-find" id="debug-find" type="search" placeholder="Filter logs" aria-label="Filter logs" />
		${view.cid ? `<button class="debug-chip debug-chip--cid" type="button" data-debug-cid="">${esc(view.cid)} ✕</button>` : ""}
		<button class="debug-chip" type="button" data-debug-act="pause" aria-pressed="${view.paused}">${view.paused ? "Resume" : "Pause"}</button>
		<button class="debug-chip" type="button" data-debug-act="clear">Clear</button>
	</div>`;
}

// The log list as drawn: which filter, and the rows on show, so new lines are
// added at the end instead of drawing all 300 again (and the scroll stays put).
let shownKey = "";
let shown = [];

function paintLogs(panel) {
	const tools = logTools();
	const toolsBox = panel.querySelector("[data-part=tools]");
	if (toolsBox.dataset.html !== tools) {
		const findFocused = document.activeElement?.id === "debug-find";
		const caret = findFocused ? document.activeElement.selectionStart : 0;
		toolsBox.innerHTML = tools;
		toolsBox.dataset.html = tools;
		const f = toolsBox.querySelector("#debug-find");
		f.value = view.find;
		if (findFocused) {
			f.focus();
			f.setSelectionRange(caret, caret);
		}
	}
	const box = panel.querySelector("#debug-log");
	const list = logMatches();
	const key = `${view.level}|${view.cid}|${view.find}`;
	const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
	const last = shown[shown.length - 1];
	const from = key === shownKey && last ? list.lastIndexOf(last) : -1;
	if (!list.length) {
		box.innerHTML = `<p class="debug-none">No logs match.</p>`;
	} else if (from >= 0 && box.querySelector(".debug-log__row")) {
		const fresh = list.slice(from + 1);
		if (!fresh.length) return;
		box.insertAdjacentHTML("beforeend", fresh.map(logRow).join(""));
		const extra = box.children.length - list.length;
		for (let i = 0; i < extra; i++) box.firstElementChild.remove();
	} else {
		box.innerHTML = list.map(logRow).join("");
		if (key !== shownKey) box.scrollTop = box.scrollHeight;
	}
	shownKey = key;
	shown = list;
	if (nearBottom) box.scrollTop = box.scrollHeight;
}

const TREND_UNITS = { "Freeze ms": "ms", "Tap answer ms": "ms", "Thread draw ms": "ms", "Grid layout ms": "ms", "Search ms": "ms", "Sync ms": "ms", "Page open ms": "ms", "Long task ms": "ms", "Heap MB": " MB", "DOM nodes": "" };
function trendsPanel() {
	const names = [...new Set([...Object.keys(TREND_UNITS), ...metrics.keys()])].filter((n) => n !== "Sync ok");
	return `<div class="debug-trends">${names
		.map((name) => {
			const pts = metrics.get(name) || [];
			const s = stats(pts);
			const unit = TREND_UNITS[name] ?? "";
			const title = name.replace(/ ms$| MB$/, "");
			return `<figure class="debug-trend"><figcaption><span>${esc(title)}</span><span class="debug-trend__last">${pts.length ? `${round(s.last, 1)}${unit}` : "—"}</span></figcaption>
				${sparkline(`t-${name}`, pts, { unit })}
				<p class="debug-trend__stats"><span>p50 ${round(s.p50, 1)}${unit}</span><span>p95 ${round(s.p95, 1)}${unit}</span><span>max ${round(s.max, 1)}${unit}</span><span>${pts.length} samples</span></p></figure>`;
		})
		.join("")}</div>`;
}

function tracesPanel() {
	if (!traces.length) return `<p class="debug-none">No traces yet. A sync with Google Drive makes one.</p>`;
	return `<div class="debug-traces">${traces
		.slice()
		.reverse()
		.map((t) => {
			const end = t.end || performance.now();
			const total = Math.max(1, end - t.start);
			const status = !t.end ? "running" : t.ok ? "ok" : "failed";
			return `<div class="debug-trace debug-trace--${status}">
				<div class="debug-trace__head"><strong>${esc(t.name)}</strong><span class="debug-status debug-status--${status}">${status === "ok" ? "✓ OK" : status === "failed" ? "✕ Failed" : "… Running"}</span><span>${Math.round(total)}ms</span><span>${time(t.at)}</span><button class="debug-cid" type="button" data-debug-cid="${esc(t.cid)}" title="Show this job's logs">${esc(t.cid)}</button></div>
				<div class="debug-trace__spans">${t.spans
					.map((s) => {
						const left = ((s.start - t.start) / total) * 100;
						const width = Math.max(1, (((s.end || end) - s.start) / total) * 100);
						return `<div class="debug-span"><span class="debug-span__name">${esc(s.name)}</span><span class="debug-span__track"><span class="debug-span__bar${s.ok ? "" : " debug-span__bar--bad"}" style="left:${left}%;width:${width}%"></span></span><span class="debug-span__ms">${Math.round((s.end || end) - s.start)}ms</span></div>`;
					})
					.join("")}</div></div>`;
		})
		.join("")}</div>`;
}

function changesPanel() {
	const kind = (n) => TYPE_LABEL[cardType(n)] || "Note";
	const edited = state.notes
		.slice()
		.sort((a, b) => ((a.updatedAt || "") < (b.updatedAt || "") ? 1 : -1))
		.slice(0, 15);
	const stateLogs = logs.filter((l) => l.tag === "State" || l.tag === "Trash").slice(-40).reverse();
	const guardLogs = logs.filter((l) => l.tag === "Data guard").slice(-20).reverse();
	const kept = safetyCount ? `${safetyCount.copies} earlier cop${safetyCount.copies === 1 ? "y" : "ies"} of ${safetyCount.cards} card${safetyCount.cards === 1 ? "" : "s"} kept on this device` : "…";
	return `<div class="debug-cols">
		<section><h2 class="debug-h">Data guard</h2>
			<p class="debug-none">${esc(kept)}</p>
			${guardLogs.length ? `<ul class="debug-list">${guardLogs.map((l) => `<li class="debug-log__row--${l.level}"><span class="debug-log__time">${time(l.t)}</span> ${esc(l.msg)}</li>`).join("")}</ul>` : `<p class="debug-none">No notes have changed since this page opened.</p>`}
		</section>
		<section><h2 class="debug-h">State changes</h2>
			${stateLogs.length ? `<ul class="debug-list">${stateLogs.map((l) => `<li><span class="debug-log__time">${time(l.t)}</span> <b>[${esc(l.tag)}]</b> ${esc(l.msg)}</li>`).join("")}</ul>` : `<p class="debug-none">Nothing has changed since this page opened.</p>`}
		</section>
		<section><h2 class="debug-h">Recently changed cards</h2>
			<ul class="debug-list">${edited
				.map((n) => `<li><code>${esc(shortId(n))}</code> ${esc(kind(n))} · ${n.createdAt === n.updatedAt ? "added" : "edited"} ${esc(ago(n.updatedAt))}${isUnsynced(n) && state.driveBackup ? ` <span class="debug-status debug-status--running">not on Drive yet</span>` : ""}</li>`)
				.join("") || `<li class="debug-none">No cards yet.</li>`}</ul>
			<h2 class="debug-h">In the Trash</h2>
			<ul class="debug-list">${state.trash
				.slice(0, 10)
				.map((e) => `<li><code>${esc(shortId(e.note))}</code> ${esc(kind(e.note))} · ${daysLeft(e)} days left</li>`)
				.join("") || `<li class="debug-none">The Trash is empty.</li>`}</ul>
		</section>
	</div>`;
}

function alertsPanel() {
	const icon = { critical: "✕", warning: "!", info: "i" };
	return `<div class="debug-tools"><button class="debug-chip" type="button" data-debug-act="ack" ${openAlerts().length ? "" : "disabled"}>Mark all as seen</button></div>
	${
		alerts.length
			? `<ul class="debug-alerts">${alerts
					.slice()
					.reverse()
					.map(
						(a) =>
							`<li class="debug-alert debug-alert--${a.level}${a.ack ? " debug-alert--ack" : ""}"><span class="debug-alert__icon" aria-hidden="true">${icon[a.level] || "!"}</span><div><strong>${esc(a.title)}</strong>${a.count > 1 ? ` <span class="debug-alert__count">×${a.count}</span>` : ""}<span class="debug-alert__level">${esc(a.level)}${a.ack ? " · seen" : ""}</span><p>${esc(a.detail)}</p></div><span class="debug-log__time">${esc(ago(a.t))}</span></li>`,
					)
					.join("")}</ul>`
			: `<p class="debug-none">No alerts. Everything looks good.</p>`
	}`;
}

function slosPanel() {
	return `<div class="debug-slos">${SLOS.map((slo) => {
		const s = sloStatus(slo);
		const state = !s.total ? "running" : s.met ? "ok" : "failed";
		const pct = round(s.ratio * 100, 1);
		return `<div class="debug-slo debug-slo--${state}">
			<div class="debug-slo__head"><strong>${esc(slo.name)}</strong><span class="debug-status debug-status--${state}">${!s.total ? "… No data" : s.met ? "✓ Met" : "✕ Missed"}</span></div>
			<p class="debug-slo__explain">${esc(slo.explain)}, ${round(slo.target * 100, 1)}% of the time.</p>
			<div class="debug-slo__nums"><span class="debug-slo__big">${s.total ? `${pct}%` : "—"}</span><span>${s.good} of ${s.total} good</span></div>
			<div class="debug-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${round(s.budget * 100)}" aria-label="Error budget left"><span style="width:${round(s.budget * 100)}%"></span></div>
			<p class="debug-slo__budget">Error budget left: ${round(s.budget * 100)}%</p>
		</div>`;
	}).join("")}</div>`;
}

// Core Web Vitals for this visit (controllers/web-vitals.js), each against Google's lines.
const RATED = { good: ["ok", "✓ Good"], "needs-work": ["running", "! Needs work"], poor: ["failed", "✕ Poor"] };
function vitalsPanel() {
	const { values, detail } = vitals();
	return `<p class="debug-none">This visit, as this browser measured it. Each is held to Google's line for a good page; a missing one isn't measured here yet (or by this browser).</p>
	<div class="debug-slos">${VITALS.map((v) => {
		const value = values[v.id];
		const has = value != null;
		const [state, word] = has ? RATED[rating(v, value)] : ["running", "… No data"];
		const shown = !has ? "—" : v.unit ? `${round(value)} ${v.unit}` : round(value, 3);
		const line = v.unit ? `${v.good} ${v.unit}` : v.good;
		const about = detail[v.id] ? ` · <code>${esc(detail[v.id])}</code>` : "";
		return `<div class="debug-slo debug-slo--${state}">
			<div class="debug-slo__head"><strong>${esc(v.name)}</strong><span class="debug-status debug-status--${state}">${word}</span></div>
			<p class="debug-slo__explain">${esc(v.explain)}.</p>
			<div class="debug-slo__nums"><span class="debug-slo__big">${shown}</span><span>good is ${line} or less${about}</span></div>
		</div>`;
	}).join("")}</div>`;
}

function freezesPanel() {
	const list = freezes.filter((f) => f.cause !== "Opening");
	const counts = new Map();
	list.forEach((f) => counts.set(f.cause, (counts.get(f.cause) || 0) + 1));
	const top = [...counts].sort((a, b) => b[1] - a[1])[0];
	const longest = list.reduce((a, f) => (f.duration > (a?.duration || 0) ? f : a), null);
	const how = freezeDetail
		? "This browser says which code ran during each freeze."
		: "This browser doesn't say which code ran, so freezes are found by a timer coming late. Open the app in Chrome or Edge to see the code.";
	const summary = `<div class="debug-freeze-sum">
		<p><strong>${list.length ? `${list.length} freeze${list.length === 1 ? "" : "s"} this visit` : "No freezes this visit"}</strong>${top ? ` · most often: <b>${esc(top[0])}</b> (${top[1]}×)` : ""}${longest ? ` · longest: ${round(longest.duration)}ms` : ""}</p>
		<p class="debug-none">A freeze is a moment of ${round(200)}ms or more when the page couldn't answer or draw. ${esc(how)}</p>
	</div>`;
	const stuck = lastVisitStuck
		? `<div class="debug-freeze debug-freeze--stuck"><div class="debug-freeze__head"><strong>The last visit may have frozen</strong><span>${esc(ago(lastVisitStuck.t))}</span></div>
			<p>It stopped without closing, while on screen, on <code>${esc(lastVisitStuck.route)}</code>${lastVisitStuck.action ? `, after ${esc(lastVisitStuck.action.type)} on <code>${esc(lastVisitStuck.action.target)}</code>` : ""}.${lastVisitStuck.running?.length ? ` Still running: ${esc(lastVisitStuck.running.join(", "))}.` : ""}</p>
			${lastVisitStuck.recent?.length ? `<ul class="debug-list">${lastVisitStuck.recent.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div>`
		: "";
	const rows = list
		.slice()
		.reverse()
		.map((f) => {
			const bad = f.duration >= 1000 ? "bad" : f.duration >= 500 ? "warn" : "ok";
			const facts = [
				["page", f.route],
				f.action && ["just before", `${f.action.type} on ${f.action.target}${f.action.ago != null ? ` (${round(f.action.ago)}ms before)` : ""}`],
				f.render ? ["placing and painting", `${round(f.render)}ms`] : null,
				f.running.length && ["jobs running", f.running.join(", ")],
				["page size", `${f.domNodes.toLocaleString()} elements${f.heapMB != null ? ` · ${f.heapMB} MB memory` : ""}`],
			].filter(Boolean);
			return `<div class="debug-freeze debug-freeze--${bad}">
				<div class="debug-freeze__head"><strong>${round(f.duration)}ms · ${esc(f.cause)}</strong><span>${time(f.t)}</span></div>
				<p class="debug-freeze__why">${esc(f.why)}</p>
				<dl class="debug-freeze__facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
				${f.scripts.length ? `<p class="debug-freeze__sub">Code that ran</p><ul class="debug-list">${f.scripts.map((sc) => `<li><b>${round(sc.duration)}ms</b> <code>${esc(sc.where)}</code> · started by ${esc(sc.started)}${sc.forced >= 5 ? ` · <span class="debug-status debug-status--failed">${round(sc.forced)}ms forced layout</span>` : ""}</li>`).join("")}</ul>` : ""}
				${f.recent.length ? `<p class="debug-freeze__sub">Just before it</p><ul class="debug-list">${f.recent.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
			</div>`;
		})
		.join("");
	return `${summary}${stuck}<div class="debug-freezes">${rows}</div>`;
}

const PANELS = { vitals: vitalsPanel, freezes: freezesPanel, trends: trendsPanel, traces: tracesPanel, changes: changesPanel, alerts: alertsPanel, slos: slosPanel };

/** Sets a part's HTML only when it changed, so what didn't change isn't drawn again. */
function setPart(name, html) {
	const el = root.querySelector(`[data-part=${name}]`);
	if (el.dataset.html === html) return;
	el.innerHTML = html;
	el.dataset.html = html;
}

let shellTab = "";
function paint() {
	if (!isOpen) return;
	if (!root.querySelector("[data-part=health]")) {
		root.innerHTML = `<div data-part="health"></div><div data-part="info"></div><div data-part="kpis"></div>${tabsHTML()}<div class="debug-panel" role="tabpanel" data-part="panel"></div><div class="debug-tip" id="debug-tip" hidden></div>`;
		shellTab = "";
	}
	series.clear();
	setPart("health", health());
	setPart("info", info());
	setPart("kpis", kpis());
	paintTabs(root.querySelector(".debug-tabs"));
	const panel = root.querySelector("[data-part=panel]");
	if (shellTab !== view.tab) {
		shellTab = view.tab;
		delete panel.dataset.html;
		shownKey = "";
		shown = [];
		panel.innerHTML = view.tab === "logs" ? `<div data-part="tools"></div><div class="debug-log" id="debug-log" role="log" aria-live="off"></div>` : "";
	}
	if (view.tab === "logs") paintLogs(panel);
	else setPart("panel", PANELS[view.tab]());
}

// Not while a finger or wheel is moving something here: a paint waits until
// the scroll is over, so scrolling the logs or the tabs never stutters.
let scrollingUntil = 0;

/** Paints soon, at most about twice a second, and never mid-scroll. */
function schedulePaint() {
	if (!isOpen || paintTimer || (view.paused && view.tab === "logs")) return;
	const wait = Math.max(500, scrollingUntil - Date.now());
	paintTimer = setTimeout(() => {
		paintTimer = 0;
		if (Date.now() < scrollingUntil) return schedulePaint();
		paint();
	}, wait);
}

async function refreshFacts() {
	device = await deviceId().catch(() => "");
	lastBackupAt = await db.getSetting("lastBackupAt", "").catch(() => "");
	storage = (await navigator.storage?.estimate?.().catch(() => null)) || null;
}

export async function renderDebug() {
	isOpen = true;
	paint();
	await refreshFacts();
	paint();
}

export function closeDebug() {
	isOpen = false;
}

// ── Watching the app ───────────────────────────────────────────────────────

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
	storage = est;
	const pct = est.usage / est.quota;
	if (pct > 0.8) alert("warning", "Storage is almost full", `${round(pct * 100)}% of this browser's space for the app is used`);
}

// How long after the page starts a long task still counts as the app opening.
const OPENING_MS = 3000;

/** Where each card's writing goes: every change logged with what made it; writing removed without a mark is an alert. */
function watchWriting() {
	const refresh = () => db.safetyCount().then((c) => (safetyCount = c)).catch(() => {});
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
	freezeDetail = initFreezeWatch({ sessionId, openingMs: OPENING_MS });
	initWebVitals(() => isOpen && view.tab === "vitals" && schedulePaint());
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
	onTelemetry(schedulePaint);
	setInterval(() => isOpen && !document.hidden && schedulePaint(), 1000); // the "ago" and uptime keep moving

	root.addEventListener("click", async (e) => {
		const tab = e.target.closest("[data-debug-tab]");
		if (tab) {
			view.tab = tab.dataset.debugTab;
			return paint();
		}
		const lv = e.target.closest("[data-debug-level]");
		if (lv) {
			view.level = lv.dataset.debugLevel;
			return paint();
		}
		const cid = e.target.closest("[data-debug-cid]");
		if (cid) {
			view.cid = cid.dataset.debugCid;
			view.tab = "logs";
			return paint();
		}
		const act = e.target.closest("[data-debug-act]")?.dataset.debugAct;
		if (act === "pause") view.paused = !view.paused;
		if (act === "routine") view.routine = !view.routine;
		if (act === "clear") logs.splice(0, logs.length);
		if (act === "ack") ackAlerts();
		if (act) paint();
	});
	root.addEventListener("input", (e) => {
		if (e.target.id !== "debug-find") return;
		view.find = e.target.value;
		paint();
	});
	const busy = () => (scrollingUntil = Date.now() + 400);
	root.addEventListener("scroll", busy, { capture: true, passive: true });
	root.addEventListener("touchmove", busy, { passive: true });
	root.addEventListener("wheel", busy, { passive: true });
	root.addEventListener("pointermove", onSparkHover);
	root.addEventListener("pointerleave", onSparkHover);
	$("#debug-copy").addEventListener("click", async () => {
		toast((await copyReport()) ? "Debug report copied. It has no note text in it" : "Couldn't copy on this browser");
	});
	// About > Report a problem: the same report, then an email to paste it into.
	$("#report-problem").addEventListener("click", async () => {
		if (!(await copyReport())) return toast("Couldn't copy on this browser. Open /debug in the search to see the report");
		toast("Report copied. Paste it into the email", 4000);
		setTimeout(() => (location.href = REPORT_MAIL), 700);
	});
}

const REPORT_MAIL = `mailto:chessurisme@gmail.com?subject=${encodeURIComponent("Sincerely Yours: a problem")}&body=${encodeURIComponent("What happened, and what were you doing?\n\n\n\nThe report (paste it here):\n\n")}`;

/**
 * The whole debug report, as the Debug page knows it, with this device's
 * error log (controllers/error-log.js): no note's text, only counts,
 * timings, kinds of card and short ids. Copies it; resolves whether it could.
 */
export async function copyReport() {
	if (!device) device = await deviceId().catch(() => "");
	const text = JSON.stringify(report({ device, version: __APP_VERSION__, browser: browser(), platform: platform(), viewport: `${innerWidth}x${innerHeight}`, cards: state.notes.length, cardTypes: cardKinds(), picturesInCards: picturesInCards(), trash: state.trash.length, sync: syncLabel(), freezes: freezeReport(), errors: errorLog() }), null, 2);
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch (_) {
		return false;
	}
}
