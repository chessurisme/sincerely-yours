// Cards saved on one device show on the person's other open devices at once,
// like mymind: the saving device pings "coming" with the new cards' ids, and
// the others show "Fetching N new cards" (views/incoming.js) straight away;
// once its backup is on Drive it pings "ready" and they sync, each card
// arriving as a faux card that turns into the real one (views/thread/arrivals.js).
//
// The line is Ably (services/live.js), open only while the app is in front.
// Without it (no Ably key on the server, no network, signed out) nothing
// changes: controllers/sync.js still looks at Drive every minute.
// Loaded by controllers/sync.js after the app has opened, never with it.
import { noted } from "../models/problems.js";
import { liveMessage, missingHere, newIds, readLiveMessage } from "../models/live-sync.js";
import { state } from "../models/state.js";
import { deviceId } from "../models/usage-share.js";
import { isOpen, listen, pause, publish } from "../services/live.js";
import { isSignedIn } from "../services/google/auth.js";
import { hideIncoming, showIncoming } from "../views/incoming.js";

// A "ready" waits this long for others behind it (a run of saves), then one sync.
const READY_WAIT_MS = 600;
// "Fetching" goes away by itself if the cards never come (the other device lost its signal).
const COMING_GIVE_UP_MS = 2 * 60 * 1000;

let me = "";
let known = new Set();
let readyTimer = 0;
let comingTimer = 0;
let syncNow = () => {};

const wanted = () => state.driveBackup && navigator.onLine && isSignedIn() && document.visibilityState === "visible";

function heard(raw) {
	const msg = readLiveMessage(raw);
	if (!msg || msg.from === me) return;
	const missing = missingHere(msg.ids, state);
	if (msg.kind === "coming") {
		if (!missing.length) return;
		showIncoming(missing.length);
		clearTimeout(comingTimer);
		comingTimer = setTimeout(hideIncoming, COMING_GIVE_UP_MS);
		return;
	}
	// "ready": Drive has it now.
	if (missing.length) showIncoming(missing.length);
	clearTimeout(comingTimer);
	clearTimeout(readyTimer);
	readyTimer = setTimeout(syncNow, READY_WAIT_MS);
}

function follow() {
	if (wanted()) listen(heard);
	else pause();
}

/** Starts the line. `sync` is controllers/sync.js: sync, run when another device says it's ready. */
export async function startLive({ sync }) {
	syncNow = sync;
	me = await deviceId().catch(noted("This device's own name for live sync could not be read", { part: "Sync" }, "")) || crypto.randomUUID();
	known = new Set(state.notes.map((n) => n.id));
	document.addEventListener("visibilitychange", follow);
	window.addEventListener("online", follow);
	window.addEventListener("offline", follow);
	follow();
}

/** A local change was queued: any card this device just made is announced as coming. */
export function changed() {
	if (!state.driveBackup || !isSignedIn()) return;
	const ids = newIds(known, state.notes);
	if (!ids.length) return;
	for (const id of ids) known.add(id);
	publish(liveMessage("coming", me, ids));
}

/** A sync finished. `uploaded`: this device's backup went up, so the others can fetch it. */
export function synced({ uploaded }) {
	// What the sync brought in is known now, so it is never announced as this device's.
	known = new Set(state.notes.map((n) => n.id));
	if (uploaded) publish(liveMessage("ready", me));
	// Signed in or out, backup turned on or off: open or close the line to match.
	follow();
}

/** Whether the line is open: then controllers/sync.js looks at Drive less often. */
export const liveOpen = () => isOpen();
