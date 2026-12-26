// Reads the server's time, for models/clock.js. The app's own server answers
// any request with a Date header that the page may read (it is the same
// site); a HEAD to /api/share with no link id is answered at once, without
// reaching its store. Once in a while is enough: a clock doesn't drift fast.
import { report } from "../models/problems.js";
import { setServerTime } from "../models/clock.js";

const EVERY_MS = 10 * 60 * 1000;
let lastAt = 0;

/** Asks the server for the time unless it was asked lately. Never throws. */
export async function readServerTime() {
	if (Date.now() - lastAt < EVERY_MS && lastAt) return;
	lastAt = Date.now();
	try {
		const sentAt = Date.now();
		const res = await fetch("/api/share", { method: "HEAD", cache: "no-store" });
		const receivedAt = Date.now();
		const server = Date.parse(res.headers.get("date") || "");
		if (Number.isFinite(server)) setServerTime(server, sentAt, receivedAt);
	} catch (e) {
		report("The server's clock could not be checked", e, { level: "warn", part: "Sync" });
		lastAt = 0;
	}
}
