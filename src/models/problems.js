// Every problem in the app is reported here, so none is hidden: in the
// browser's console, and in Debug > Problems (type "/debug" in the search),
// which keeps the newest ones on this device after a reload. Each says what
// went wrong, the likely reason, what to do, and the error itself, cleaned
// (problem-words.js). `what` is always our own words, never a card's.
import { explain, placesOf, safeText, technicalLine } from "./problem-words.js";
import { alert, log } from "./telemetry.js";

const KEY = "sy-error-log";
const MAX = 40;
// The same problem again only counts up for this long, so a retry every minute doesn't bury the rest.
const REPEAT_MS = 10 * 60 * 1000;

let list = null;

function read() {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
		return Array.isArray(saved) ? saved.filter((p) => p && typeof p.what === "string") : [];
	} catch (_) {
		return [];
	}
}

function keep() {
	try {
		localStorage.setItem(KEY, JSON.stringify(list));
	} catch (_) {
		/* no storage (or a service worker): kept for this visit only */
	}
}

/** The problems on this device, oldest first. */
export function problems() {
	return (list ??= read());
}

export function clearProblems() {
	list = [];
	keep();
}

/** A problem as text, for the console and for copying. */
export function problemText(p) {
	return [
		`What went wrong: ${p.what}`,
		`Likely reason: ${p.why}`,
		`What to do: ${p.next}`,
		p.technical && `Technical: ${p.technical}`,
		p.places?.length && `Where in the code: ${p.places.join(" < ")}`,
	].filter(Boolean).join("\n");
}

/**
 * Reports a problem. `what`: what didn't work, a plain sentence with no card's
 * words in it. `level`: "error" (something of the person's is at stake, or
 * what they asked for failed), "warn" (the app carries on without it) or "info".
 * `why` and `next` replace the words worked out from the error. Never throws:
 * it runs inside catch blocks. Returns the problem.
 */
export function report(what, error = null, { part = "App", level = "error", why = "", next = "", cid = "" } = {}) {
	const words = explain(error);
	// Being offline is not the app breaking.
	if (level === "error" && words.kind === "offline") level = "warn";
	const p = {
		at: new Date().toISOString(),
		part,
		level,
		what: safeText(what),
		why: why || words.why,
		next: next || words.next,
		technical: error ? technicalLine(error) : "",
		places: placesOf(error),
		times: 1,
	};
	const all = problems();
	const same = all.findIndex((x) => x.what === p.what && x.technical === p.technical);
	const before = same >= 0 ? all[same] : null;
	if (before) {
		p.times = (before.times || 1) + 1;
		p.since = before.since || before.at;
		all.splice(same, 1);
	}
	all.push(p);
	if (all.length > MAX) all.splice(0, all.length - MAX);
	// The time it was last printed: a run of the same one prints once.
	const quiet = before && Date.now() - Date.parse(before.shown || before.at) < REPEAT_MS;
	p.shown = quiet ? before.shown || before.at : p.at;
	keep();
	if (level === "error") alert("critical", p.what, `${p.why} ${p.next}`, { cid, silent: true });
	else log(part, `${p.what}. ${p.why}`, { level, cid, silent: true });
	if (!quiet) (level === "error" ? console.error : level === "warn" ? console.warn : console.info)(`[Sincerely Yours · ${part}]\n${problemText(p)}`);
	return p;
}

/** For `.catch(…)`: reports the problem and carries on with `fallback`. */
export const noted = (what, options = {}, fallback = undefined) => (error) => {
	report(what, error, { level: "warn", ...options });
	return fallback;
};

/** A toast's words: what went wrong, why, and what to do. */
export const problemToast = (p) => `${p.what.replace(/[.!]?$/, ".")} ${p.why} ${p.next}`;
