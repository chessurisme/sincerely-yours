// Errors no one caught: they go with the other problems (models/problems.js),
// to the console and Debug > Problems. Also says once, at the start, when the
// browser won't let the app remember small things; the many places that keep
// one (a fold, a tab, a try) then stay quiet about it.
import { isWriteFailure } from "../models/persistence.js";
import { problemKind } from "../models/problem-words.js";
import { report } from "../models/problems.js";

function checkSmallStorage() {
	try {
		localStorage.setItem("sy-check", "1");
		localStorage.removeItem("sy-check");
	} catch (e) {
		report("This browser does not let the app remember small things, like open tabs", e, { level: "warn", part: "Storage" });
	}
}

export function initErrorLog() {
	checkSmallStorage();
	window.addEventListener("error", (e) => {
		// The browser's note that a resize report waited a frame: harmless, not a bug.
		if (/ResizeObserver loop/i.test(e.message || "")) return;
		// A browser extension's or another site's script tells nothing but "Script error."
		if (!e.error && !e.message) return;
		report("Something in the app broke", e.error || Object.assign(new Error(e.message), { stack: e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : "" }), { part: "App" });
	});
	window.addEventListener("unhandledrejection", (e) => {
		// A save that failed is reported, in its own words, by controllers/app.js.
		if (isWriteFailure(e.reason)) return;
		const kind = problemKind(e.reason);
		// Being offline, signed out or stopped isn't a bug.
		const calm = ["offline", "sign_in", "stopped", "timeout"].includes(kind);
		report(calm ? "Something in the background did not finish" : "Something in the app broke", e.reason, { part: "App", level: calm ? "info" : "error" });
	});
}
