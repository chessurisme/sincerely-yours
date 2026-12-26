// What an error means, in plain words: why it likely happened and what to do
// next. Pure, so it can be tested (tests/problems.test.js). It also cleans the
// technical line, which people copy and paste elsewhere: never a card's words,
// a key, an email or a full address (docs/wiki/settings.md, "Problems").

const HERE = "Your cards on this device are still here.";

const WORDS = {
	offline: ["The internet did not answer. The Wi-Fi or data may be off or weak.", "Check your internet, then try again."],
	timeout: ["It took too long, so the app stopped waiting. The internet may be slow.", "Try again on a faster connection."],
	sign_in: ["Google no longer lets this device in. This happens when a sign-in gets old or is removed.", `Go to Profile > Log-in/Sign up and sign in again. ${HERE}`],
	locked: ["The backup on Google Drive is locked with a password, and this device does not have it.", "If the app asks for the password, type the one you made. If it does not ask, turn the lock off in Settings > Data on a device that still has your cards, then sign in here again."],
	locked_file: ["This file was locked with a password this device does not have.", "Sync again on a device that still opens it, then sync here."],
	drive_full: ["Your Google account has no space left.", "Free up space in Google Drive, Gmail or Photos, then sync again."],
	drive_permission: ["Google did not give the app permission to use its folder on Google Drive.", "Sign in again (Profile > Log-in/Sign up) and tick the Google Drive box when Google asks."],
	google_server: ["Google's server was too busy or broke for a moment. Your backup is still there.", "Wait 2 minutes, then try again. It often takes more than one try."],
	busy: ["The server got too many requests at once.", "Wait a few minutes, then try again."],
	not_set_up: ["This part is not set up on the server.", "Nothing is broken on your device. The app's owner has to add its key in Vercel."],
	drive_busy: ["Google Drive got too many requests at once.", "Wait a few minutes. The app tries again by itself."],
	drive_missing: ["A file the app needs is no longer on Google Drive.", "Sync on a device that still has your cards, then sync here."],
	drive_changed: ["Another device saved to Google Drive at the same time.", "Nothing to do. The app syncs again by itself."],
	server: ["The other server had a problem of its own.", "Wait a few minutes, then try again."],
	volume: ["One part of the backup on Google Drive is missing or does not read right. The app stopped so it would not write over your good copy.", "Do not erase any other device. Open the app on one that still has your cards, then go to Settings > Recovery > Upload every volume again."],
	backup_unread: ["The backup on Google Drive could not be read. The app left it as it was.", "Update the app on every device, then sync again. Do not erase any other device."],
	device_full: ["This device has no space left for the app.", "Free up some space, then try again."],
	newer: ["Your cards were saved by a newer version of the app than this one.", "Reload the page to get the new version."],
	blocked: ["The browser does not let the app keep things here. This can be a private window, or site data turned off.", "Open the app in a normal window with site data turned on."],
	storage: ["The browser could not read or save in the place where your cards are kept.", "Close other tabs of the app and reload. If it goes on, download a copy from Settings > Data."],
	app_part: ["A part of the app did not load. The app was updated while open, or the internet dropped.", "Check your internet, then reload the page."],
	permission: ["The browser or the person said no to this.", "Look at the site's permissions in your browser, then try again."],
	stopped: ["It was stopped before it finished.", "Try again if you still want it."],
	bad_data: ["What came back was not in a form the app can read.", "Try again. If it goes on, copy this and send it to be fixed."],
	bug: ["This looks like a mistake in the app's own code. You did nothing wrong.", "Reload the page. If it happens again, copy this and send it to be fixed."],
	unknown: ["The app does not know why yet.", "Try again. If it goes on, copy this and send it to be fixed. The technical line has the best clue."],
};

// Short codes the app's own services throw, as a message or a code.
const CODES = {
	needs_sign_in: "sign_in",
	unauthorized: "sign_in",
	locked_backup: "locked",
	locked_file: "locked_file",
	offline: "offline",
	unreachable: "offline",
	slow_down: "busy",
	busy: "busy",
	not_configured: "not_set_up",
	server_not_configured: "not_set_up",
};

/** The kind of trouble an error is: a key of WORDS, or "said" when its message is already a plain sentence. */
export function problemKind(error) {
	if (!error) return "unknown";
	const name = String(error.name || "");
	const message = String(error.message || (typeof error === "string" ? error : ""));
	const code = error.code ?? error.status;
	const reason = String(error.reason || "");
	const known = CODES[message] || (typeof code === "string" && CODES[code]);
	// A short code may only say what the caller made of it: what caused it knows better.
	const under = known && error.cause ? problemKind(error.cause) : "";
	if (known) return under && !["unknown", "said", "bug"].includes(under) ? under : known;
	// "Please try again" says nothing: what is under it does.
	if (error.cause && /please try again/i.test(message)) return problemKind(error.cause);
	if (CODES[reason]) return CODES[reason];
	if (/dynamically imported module|importing a module script|error loading dynamically|preload css/i.test(message)) return "app_part";
	if (name === "TimeoutError") return "timeout";
	if (/failed to fetch|networkerror|load failed|network connection was lost|network request failed|appears to be offline|^could not reach/i.test(message)) return "offline";
	if (/quota.?exceeded/i.test(reason) && /storage/i.test(reason)) return "drive_full";
	if (typeof code === "number" && name !== "DOMException" && !(typeof DOMException !== "undefined" && error instanceof DOMException)) {
		if (code === 401) return "sign_in";
		if (code === 429 || /rate.?limit/i.test(reason)) return /^Google returned/.test(message) ? "drive_busy" : "busy";
		if (/^Google returned/.test(message)) {
			if (code >= 500) return "google_server";
			if (code === 403) return "drive_permission";
			if (code === 404) return "drive_missing";
		}
		if (code === 412) return "drive_changed";
		if (code >= 500) return "server";
	}
	if (/^Volume \d+ /.test(message)) return "volume";
	if (/^The backup (on Google Drive )?could(n't| not) be read/.test(message)) return "backup_unread";
	if (name === "QuotaExceededError" || /no space|disk.?full/i.test(message)) return "device_full";
	if (name === "VersionError") return "newer";
	if (name === "SecurityError") return "blocked";
	if (name === "NotAllowedError") return "permission";
	if (name === "AbortError") return "stopped";
	if (["InvalidStateError", "UnknownError", "DataError", "NotFoundError", "ConstraintError", "DataCloneError", "TransactionInactiveError"].includes(name)) return "storage";
	if (name === "SyntaxError") return "bad_data";
	if (["TypeError", "ReferenceError", "RangeError"].includes(name)) return "bug";
	if (/^[A-Z][^\s]*\s\S+\s\S/.test(message)) return "said";
	return "unknown";
}

/** { kind, why, next } for an error, in plain words. */
export function explain(error) {
	const kind = problemKind(error);
	if (kind === "said") return { kind, why: `${safeText(error.message).replace(/[.!]?$/, ".")}`, next: WORDS.unknown[1] };
	const [why, next] = WORDS[kind];
	return { kind, why, next };
}

/** Text fit to be pasted anywhere: no quoted words, emails, keys or full addresses. */
export function safeText(text, max = 300) {
	return String(text ?? "")
		.replace(/\s+/g, " ")
		.replace(/\b(?:data|blob):[^\s"')]+/gi, "(a file)")
		// The host says which service it was; the rest can hold a key or what someone read.
		.replace(/\b(https?:\/\/)(?:[^\s/"'@]*@)?([^\s/"')?#]+)[^\s"')]*/gi, "$1$2/…")
		.replace(/\bBearer\s+\S+/gi, "Bearer (hidden)")
		.replace(/[^\s@"'<>(]+@[^\s@"'<>)]+\.\w+/g, "(email hidden)")
		// A parser quotes the text it stopped at, which can be a card's own words.
		.replace(/"[^"]*"|“[^”]*”|"[^"]*$/g, '"…"')
		.replace(/(^|[\s(:,])'(?![\w$.[\]-]{1,40}')[^']*'/g, "$1'…'")
		.replace(/[\w-]{32,}/g, "(code hidden)")
		.trim()
		.slice(0, max);
}

/** The error itself in one line, cleaned: its name, message, codes, and what caused it. */
export function technicalLine(error) {
	const parts = [];
	for (let e = error, depth = 0; e && depth < 3; e = e.cause, depth++) {
		const name = String(e.name || "Error");
		let message = String(e.message || (typeof e === "string" ? e : ""));
		if (name === "SyntaxError") message = message.replace(/'[^']*'/g, "'…'").replace(/".*"/g, '"…"');
		const codes = [["code", e.code], ["status", e.status], ["reason", e.reason]].filter(([, v]) => v !== undefined && v !== "" && v !== 0 && v !== message).map(([k, v]) => `${k} ${safeText(v, 60)}`);
		parts.push(`${name}${message ? `: ${safeText(message)}` : ""}${codes.length ? ` (${codes.join(", ")})` : ""}`);
	}
	return parts.join(" · caused by ");
}

/** Where in the app's code it broke: up to three places, never the message a stack starts with. */
export function placesOf(error) {
	const out = [];
	for (const line of String(error?.stack || "").split("\n")) {
		const at = /([\w./@-]+\.m?js)(?:\?[^:\s)]*)?:(\d+):(\d+)\)?\s*$/.exec(line);
		if (at) out.push(`${at[1].replace(/^.*?\/(?=(?:build|src)\/)/, "").split("/").slice(-3).join("/")}:${at[2]}:${at[3]}`);
		if (out.length === 3) break;
	}
	return out;
}
