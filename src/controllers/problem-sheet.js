// A problem that stops something big (signing in, bringing cards back, an
// import) says so in a sheet that stays until it's closed. Its main button
// does something about it: sign in, or try again. The other one leads to the
// whole list (Debug > Problems).
import { hideSheet, tell } from "../views/components/sheet.js";
import { go } from "./route.js";

const SIGN_IN = ["sign_in", "drive_permission"];

/**
 * `p` is what models/problems.js: report returned. `retry` runs the same thing
 * again. `over`: the open sheet is this job's own progress, so it goes first
 * (tell() waits for any other).
 */
export function showProblem(p, { retry = null, note = "", over = false } = {}) {
	if (over) hideSheet(true);
	const details = () => go("debug");
	// Loaded on the tap: account.js brings in this file.
	const signIn = async () => (await import("./account.js")).signInWithGoogle();
	const main = SIGN_IN.includes(p.kind) ? { cta: "Sign in", onCta: signIn } : retry ? { cta: "Try again", onCta: retry } : null;
	tell({
		title: p.what,
		text: [p.why, p.next, note].filter(Boolean).join(" "),
		...(main ? { ...main, other: "See the details", onOther: details } : { cta: "See the details", onCta: details, other: "Close" }),
	});
}
