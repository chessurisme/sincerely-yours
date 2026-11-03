// A small, private error log: when something breaks on this device, what
// broke (the error's message and where in the app's code), never any note's
// text. It stays in this browser; About shows "Copy error log" once there is
// one, to paste into an email to the developer.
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
	paint();
}

function paint() {
	const btn = document.getElementById("copy-error-log");
	if (btn) btn.hidden = !read().length;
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
	const btn = document.getElementById("copy-error-log");
	btn?.addEventListener("click", async () => {
		const text = [`Sincerely Yours error log (${navigator.userAgent})`, ...read().map((x) => `${x.at} ${x.message}${x.times ? ` (×${x.times})` : ""} ${x.where}`)].join("\n");
		try {
			await navigator.clipboard.writeText(text);
			btn.textContent = "Copied. Paste it in an email";
		} catch (_) {
			btn.textContent = "Couldn't copy on this browser";
		}
		setTimeout(() => (btn.textContent = "Copy error log"), 2500);
	});
	paint();
}
