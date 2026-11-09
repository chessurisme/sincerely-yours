// Core Web Vitals for this visit, as the browser reports them, for the Debug
// page's Vitals tab (controllers/debug.js):
//   LCP  how long till the biggest thing on the first screen was drawn
//   INP  the slowest answer to a tap or key (from the 50 slowest, one is let off for every 50 taps)
//   CLS  how much things jumped about while being read (the worst burst)
//   TTFB how long till the first byte of the page came back
//   FCP  how long till anything at all was drawn
// Chromium reports all five; Safari and Firefox some (a missing one shows as "no data").
import { log, metric } from "../models/telemetry.js";

// Google's lines between good, needs work and poor.
export const VITALS = [
	{ id: "lcp", name: "LCP", explain: "Largest Contentful Paint: when the biggest thing on the first screen showed", unit: "ms", good: 2500, poor: 4000 },
	{ id: "inp", name: "INP", explain: "Interaction to Next Paint: the slowest a tap or key took to show its answer", unit: "ms", good: 200, poor: 500 },
	{ id: "cls", name: "CLS", explain: "Cumulative Layout Shift: how much the page jumped while you read", unit: "", good: 0.1, poor: 0.25 },
	{ id: "ttfb", name: "TTFB", explain: "Time to First Byte: how long the page took to start arriving", unit: "ms", good: 800, poor: 1800 },
	{ id: "fcp", name: "FCP", explain: "First Contentful Paint: when anything at all first showed", unit: "ms", good: 1800, poor: 3000 },
];

const values = { lcp: null, inp: null, cls: null, ttfb: null, fcp: null };
const detail = { lcp: "", inp: "", cls: "" };
let onChange = () => {};

/** What this visit measured so far: { lcp, inp, cls, ttfb, fcp } (null where nothing yet), and what each was about. */
export function vitals() {
	return { values: { ...values }, detail: { ...detail } };
}

/** "good", "needs-work" or "poor" for a vital's value. */
export function rating(v, value) {
	return value <= v.good ? "good" : value <= v.poor ? "needs-work" : "poor";
}

/** A short name for an element, like `img.card__image` or `p` (nothing for none). */
function describe(el) {
	if (!el || !el.tagName) return "";
	const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/)[0] : "";
	return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}`;
}

function observe(type, fn, opts = {}) {
	if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return;
	try {
		new PerformanceObserver((list) => {
			fn(list.getEntries());
			onChange();
		}).observe({ type, buffered: true, ...opts });
	} catch (_) {}
}

/** Starts watching; `changed()` runs when a value moves. */
export function initWebVitals(changed = () => {}) {
	if (typeof PerformanceObserver !== "function") return;
	onChange = changed;

	const nav = performance.getEntriesByType?.("navigation")?.[0];
	if (nav && nav.responseStart > 0) values.ttfb = Math.max(0, nav.responseStart - (nav.activationStart || 0));

	observe("paint", (entries) => {
		const fcp = entries.find((e) => e.name === "first-contentful-paint");
		if (fcp) values.fcp = fcp.startTime;
	});

	// LCP: the last candidate before the first tap or key (the browser stops reporting after).
	observe("largest-contentful-paint", (entries) => {
		const last = entries[entries.length - 1];
		if (!last) return;
		values.lcp = last.startTime;
		detail.lcp = describe(last.element) || (last.url ? "a picture" : "");
	});

	// CLS: shifts not caused by a tap, grouped into bursts (under 1s apart, under 5s long); the worst burst counts.
	let burst = 0;
	let burstStart = 0;
	let burstLast = 0;
	let burstSources = [];
	observe("layout-shift", (entries) => {
		for (const e of entries) {
			if (e.hadRecentInput) continue;
			if (burst && (e.startTime - burstLast > 1000 || e.startTime - burstStart > 5000)) {
				burst = 0;
				burstSources = [];
			}
			if (!burst) burstStart = e.startTime;
			burst += e.value;
			burstLast = e.startTime;
			for (const s of e.sources || []) {
				const name = describe(s.node);
				if (name && !burstSources.includes(name)) burstSources.push(name);
			}
			if (burst > (values.cls || 0)) {
				values.cls = burst;
				detail.cls = burstSources.slice(0, 3).join(", ");
			}
		}
		if (values.cls == null) values.cls = 0;
	});

	// INP: each tap or key's longest event; with many, the very slowest few are let off (one per 50).
	let slowest = []; // the slowest taps, slowest first: { id, duration, name, target }
	let interactions = 0;
	const seen = new Set();
	observe(
		"event",
		(entries) => {
			for (const e of entries) {
				if (!e.interactionId) continue;
				if (!seen.has(e.interactionId)) {
					seen.add(e.interactionId);
					interactions++;
				}
				const had = slowest.find((s) => s.id === e.interactionId);
				if (had && had.duration >= e.duration) continue;
				if (had) slowest = slowest.filter((s) => s !== had);
				slowest.push({ id: e.interactionId, duration: e.duration, name: e.name, target: describe(e.target) });
			}
			// Only the slowest few can ever be picked: the list stays short on a long visit.
			slowest = slowest.sort((a, b) => b.duration - a.duration).slice(0, 12);
			if (seen.size > 2000) seen.clear();
			const pick = slowest[Math.min(slowest.length - 1, Math.floor(interactions / 50))];
			if (pick) {
				values.inp = pick.duration;
				detail.inp = `${pick.name}${pick.target ? ` on ${pick.target}` : ""}`;
			}
		},
		{ durationThreshold: 16 },
	);
	// A first input with no event entries yet still counts as one tap.
	observe("first-input", (entries) => {
		const e = entries[0];
		if (e && values.inp == null) values.inp = e.duration;
	});

	// Once, when the page is first hidden: the visit's numbers go to the trends and logs.
	let reported = false;
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden || reported) return;
		reported = true;
		const parts = [];
		for (const v of VITALS) {
			const value = values[v.id];
			if (value == null) continue;
			metric(`${v.name}${v.unit ? ` ${v.unit}` : ""}`, value);
			parts.push(`${v.name} ${v.unit ? Math.round(value) + v.unit : value.toFixed(3)} (${rating(v, value)})`);
		}
		if (parts.length) log("App", `Web vitals: ${parts.join(" · ")}`, { level: "routine" });
	});
}
