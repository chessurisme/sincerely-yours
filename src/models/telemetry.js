// What the app is doing, for the Debug page (type "/debug" in the search).
// Logs, numbers over time (trends), traces of longer jobs like a sync, alerts
// and service goals (SLOs). It stays in memory on this device, and it never
// holds any note's text: only counts, timings, ids and names of app parts.

const MAX_LOGS = 600;
const MAX_POINTS = 120;
const MAX_TRACES = 60;
const MAX_ALERTS = 60;

const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

/** This visit's id: every log and trace carries it. */
export const sessionId = `s-${rand(4)}`;
export const startedAt = Date.now();

/** A new correlation id: ties together the logs and spans of one job. */
export const newCid = () => `c-${rand(3)}`;

export const logs = [];
export const metrics = new Map(); // name -> [{ t, v }]
export const traces = [];
export const alerts = [];

const listeners = new Set();
let notifyQueued = false;
/** Called (at most once a frame) when anything is recorded. */
export function onTelemetry(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}
function notify() {
	if (notifyQueued || !listeners.size) return;
	notifyQueued = true;
	const run = () => {
		notifyQueued = false;
		listeners.forEach((fn) => fn());
	};
	if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
	else setTimeout(run, 16);
}

const push = (list, item, max) => {
	list.push(item);
	if (list.length > max) list.splice(0, list.length - max);
};

// The browser's console tells the same story (routine lines under "Verbose").
// Not in Node, where the tests run.
const ECHO = { error: "error", warn: "warn", info: "info", routine: "debug" };
function echo(tag, msg, level) {
	if (typeof document !== "undefined") console[ECHO[level] || "info"](`[Sincerely Yours · ${tag}] ${msg}`);
}

/** One line in the log. `tag` names the part of the app, like "Grid" or "Synchronizer". `silent` keeps it out of the console (models/problems.js prints its own). */
export function log(tag, msg, { level = "info", cid = "", silent = false } = {}) {
	push(logs, { t: Date.now(), level, tag, msg: String(msg).slice(0, 300), cid }, MAX_LOGS);
	if (!silent) echo(tag, msg, level);
	notify();
}

/** One number for a trend, like how long the cards took to draw. */
export function metric(name, v) {
	if (!Number.isFinite(v)) return;
	let list = metrics.get(name);
	if (!list) metrics.set(name, (list = []));
	push(list, { t: Date.now(), v }, MAX_POINTS);
	notify();
}

/** Raises an alert; the same one again counts up instead of adding a line. */
export function alert(level, title, detail = "", { cid = "", silent = false } = {}) {
	const last = alerts.find((a) => a.title === title && !a.ack);
	if (last) {
		last.count++;
		last.t = Date.now();
		last.detail = detail || last.detail;
	} else push(alerts, { id: rand(3), t: Date.now(), level, title, detail, cid, count: 1, ack: false }, MAX_ALERTS);
	log("Alert", `${title}${detail ? `: ${detail}` : ""}`, { level: level === "critical" ? "error" : "warn", cid, silent });
}

export function ackAlerts() {
	alerts.forEach((a) => (a.ack = true));
	notify();
}

/**
 * Starts a trace: a job made of steps (spans). `span(name)` returns a function
 * that ends that step; `end(ok)` ends the whole trace and logs how it went.
 */
export function startTrace(name, { tag = name } = {}) {
	const cid = newCid();
	const trace = { cid, name, start: performance.now(), at: Date.now(), end: 0, ok: true, spans: [] };
	push(traces, trace, MAX_TRACES);
	log(tag, `${name} started`, { cid, level: "routine" });
	return {
		cid,
		span(spanName) {
			const s = { name: spanName, start: performance.now(), end: 0, ok: true };
			trace.spans.push(s);
			return (ok = true) => {
				s.end = performance.now();
				s.ok = ok;
				notify();
			};
		},
		end(ok = true, note = "", { quiet = false } = {}) {
			trace.end = performance.now();
			trace.ok = ok;
			trace.spans.forEach((s) => s.end || (s.end = trace.end));
			const ms = Math.round(trace.end - trace.start);
			metric(`${name} ms`, ms);
			// A routine job that went fine (nothing came in) is routine; a failure is always an error.
			log(tag, `${name} ${ok ? "finished" : "failed"} in ${ms}ms${note ? ` · ${note}` : ""}`, { level: !ok ? "error" : quiet ? "routine" : "info", cid });
		},
	};
}

/** Times `fn` and records it as a metric; returns what fn returns. */
export function timed(name, fn) {
	const t0 = performance.now();
	try {
		return fn();
	} finally {
		metric(name, performance.now() - t0);
	}
}

// ── Service goals ─────────────────────────────────────────────────────────
// Each goal: of the events counted, how many were good, against a target.
export const SLOS = [
	{ id: "draw", name: "Cards draw quickly", metric: "Thread draw ms", good: (v) => v <= 200, target: 0.95, explain: "Drawing the cards takes 200ms or less" },
	{ id: "grid", name: "Grid stays smooth", metric: "Grid layout ms", good: (v) => v <= 50, target: 0.95, explain: "Placing the cards takes 50ms or less" },
	{ id: "search", name: "Search feels instant", metric: "Search ms", good: (v) => v <= 100, target: 0.99, explain: "A search shows results in 100ms or less" },
	{ id: "sync", name: "Sync works", metric: "Sync ok", good: (v) => v === 1, target: 0.99, explain: "A sync with Google Drive goes through" },
	{ id: "route", name: "Pages open quickly", metric: "Page open ms", good: (v) => v <= 100, target: 0.99, explain: "A page opens in 100ms or less" },
];

/** How a goal is doing: events, good share, and how much of the error budget is left (0..1). */
export function sloStatus(slo) {
	const list = metrics.get(slo.metric) || [];
	const total = list.length;
	const good = list.filter((p) => slo.good(p.v)).length;
	const ratio = total ? good / total : 1;
	const allowed = (1 - slo.target) * total;
	const bad = total - good;
	const budget = total ? Math.max(0, allowed ? 1 - bad / allowed : bad ? 0 : 1) : 1;
	return { total, good, ratio, budget, met: ratio >= slo.target };
}

/** Middle and 95th-percentile of a metric. */
export function stats(list) {
	if (!list || !list.length) return { last: 0, p50: 0, p95: 0, max: 0 };
	const vals = list.map((p) => p.v).sort((a, b) => a - b);
	const at = (q) => vals[Math.min(vals.length - 1, Math.floor(q * vals.length))];
	return { last: list[list.length - 1].v, p50: at(0.5), p95: at(0.95), max: vals[vals.length - 1] };
}

/** Everything, as plain data, for "Copy report". */
export function report(extra = {}) {
	return {
		session: sessionId,
		startedAt: new Date(startedAt).toISOString(),
		...extra,
		alerts,
		slos: SLOS.map((s) => ({ name: s.name, target: s.target, ...sloStatus(s) })),
		metrics: Object.fromEntries([...metrics].map(([k, v]) => [k, stats(v)])),
		traces: traces.slice(-20).map((t) => ({ cid: t.cid, name: t.name, ms: Math.round((t.end || performance.now()) - t.start), ok: t.ok, spans: t.spans.map((s) => ({ name: s.name, ms: Math.round((s.end || performance.now()) - s.start), ok: s.ok })) })),
		logs: logs.slice(-200).map((l) => `${new Date(l.t).toISOString()} ${l.level.toUpperCase()} [${l.tag}] ${l.msg}${l.cid ? ` (${l.cid})` : ""}`),
	};
}
