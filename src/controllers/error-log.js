// A small, private error log: when something breaks on this device, what
// broke (the error's message and where in the app's code), never any note's
// text. It stays in this browser, and goes in the debug report (About >
// Report a problem, and the Debug page's copy: controllers/debug.js).
import { alert } from "../models/telemetry.js";

const KEY = "sy-error-log";
const MAX = 30;

function read() {
	try {
		return JSON.parse(localStorage.getItem(KEY) || "[]");
	} catch (_) {
		return [];
	}
}

function record(message, where) {
	alert("critical", "Something broke", `${String(message || "Unknown error").slice(0, 160)}${where ? ` at ${String(where).replace(/^https?:\/\/[^/]+/, "")}` : ""}`);
	const list = read();
	const entry = { at: new Date().toISOString(), message: String(message || "Unknown error").slice(0, 200), where: String(where || "").replace(/^https?:\/\/[^/]+/, "").slice(0, 160) };
	// The same error again only counts once in a row.
	const last = list[list.length - 1];
	if (last && last.message === entry.message && last.where === entry.where) last.times = (last.times || 1) + 1;
	else list.push(entry);
	try {
		localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
	} catch (_) {}
}

/** The errors kept on this device, oldest first, for the debug report (controllers/debug.js). */
export function errorLog() {
	return read().map((x) => `${x.at} ${x.message}${x.times ? ` (×${x.times})` : ""} ${x.where}`.trim());
}

export function initErrorLog() {
	window.addEventListener("error", (e) => {
		// The browser's note that a resize report waited a frame: harmless, not a bug.
		if (/ResizeObserver loop/i.test(e.message || "")) return;
		record(e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : "");
	});
	window.addEventListener("unhandledrejection", (e) => {
		const r = e.reason;
		// Being offline isn't a bug.
		if (r && /Failed to fetch|NetworkError|Load failed|needs_sign_in|AbortError/i.test(`${r.name} ${r.message}`)) return;
		record(r && r.message ? r.message : String(r), r && r.stack ? String(r.stack).split("\n")[1]?.trim() : "");
	});
}
