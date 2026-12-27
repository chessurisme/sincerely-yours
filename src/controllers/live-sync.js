// A change made on one device shows on the person's other open devices at once, like
// mymind. The card itself goes over the live line, locked with the person's own key
// (services/live-seal.js, live-key.js), and is merged there as Drive's copy would be.
// Google Drive is still the record: once the backup is there, "ready" makes the others sync.
// What can't go locked (no key yet, too big, many at once) goes the slower way: "coming"
// with the new cards' ids, and "Fetching N new cards" (views/incoming.js) until "ready".
//
// The line is Ably (services/live.js), open only while the app is in front.
// Without it (no Ably key on the server, no network, signed out) nothing
// changes: controllers/sync.js still looks at Drive every minute.
// Loaded by controllers/sync.js after the app has opened, never with it.
import { AGE_KEY } from "../models/age.js";
import { db } from "../models/db.js";
import { HELD_WAIT_MS, heldSince, holdLive } from "../models/live-held.js";
import { changeOf, createTrail, MAX_CHANGES, MAX_DELETES, readChange } from "../models/live-change.js";
import { changeMessage, liveMessage, missingHere, readLiveMessage } from "../models/live-sync.js";
import { mergeRemote } from "../models/merge.js";
import { noted, report } from "../models/problems.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { markLive } from "../models/sync-status.js";
import { log } from "../models/telemetry.js";
import { deviceId } from "../models/usage-share.js";
import { askForKey, currentKey, keyNamed } from "../services/live-key.js";
import { openChange, sealChange } from "../services/live-seal.js";
import { isOpen, listen, pause, publish } from "../services/live.js";
import { isSignedIn } from "../services/google/auth.js";
import { hideIncoming, showIncoming } from "../views/incoming.js";
import { dayKey } from "../utils/dates.js";
import { reader } from "../views/reader/elements.js";
import { renderThread } from "../views/thread/thread.js";
import { opsDone } from "./api-inbox.js";

// A "ready" waits this long for others behind it (a run of saves), then one sync.
const READY_WAIT_MS = 200;
// The first change goes at once; while someone types, the card goes at most this often.
const SEND_GAP_MS = 1000;
// "Fetching" goes away by itself if the cards never come (the other device lost its signal).
const COMING_GIVE_UP_MS = 2 * 60 * 1000;

let me = "";
let trail = createTrail();
let readyTimer = 0;
let comingTimer = 0;
let heldTimer = 0;
let syncNow = () => {};

const wanted = () => state.driveBackup && navigator.onLine && isSignedIn() && document.visibilityState === "visible";

/** Whether cards may go over the line: past the age check, and not turned off on this device (Developer). */
const mayGo = async () => (await db.getSetting(AGE_KEY, null)) === "ok" && (await db.getSetting("liveCards", true));

// ── Sending ────────────────────────────────────────────────────────────────

const waiting = new Map(); // "note:<id>" → { kind, id }
let sendTimer = 0;
let sentAt = 0;
let sending = Promise.resolve();

function sendSoon() {
	if (sendTimer) return;
	sendTimer = setTimeout(() => {
		sendTimer = 0;
		sentAt = Date.now();
		sending = sending.then(sendWaiting).catch(noted("A change could not be sent straight to your other devices. It still goes through Google Drive", { part: "Sync" }));
	}, Math.max(0, sentAt + SEND_GAP_MS - Date.now()));
}

async function sendWaiting() {
	const list = [...waiting.values()];
	waiting.clear();
	const slow = []; // new cards the others can only be told of
	const many = list.length > MAX_CHANGES || list.filter((c) => c.kind === "gone").length > MAX_DELETES;
	const key = !many && (await mayGo()) ? await currentKey() : null;
	for (const { kind, id, made } of list) {
		const change = key && changeOf(kind, id, state, [state.synced?.[id], ...trail.over(id)].filter(Boolean));
		const sealed = change ? await sealChange(key.cryptoKey, change) : "";
		if (sealed && (await publish(changeMessage(me, key.id, sealed)))) continue;
		if (made && (change || !key)) slow.push(id);
	}
	if (slow.length) publish(liveMessage("coming", me, slow));
}

/** A local change was queued: it goes to the other open devices now, ahead of Drive. */
export function changed() {
	if (!state.driveBackup || !isSignedIn()) return;
	const fresh = trail.fresh(state);
	const made = new Set(fresh.made);
	for (const id of fresh.notes) waiting.set(`note:${id}`, { kind: "note", id, made: made.has(id) || !!waiting.get(`note:${id}`)?.made });
	for (const id of fresh.gone) waiting.set(`gone:${id}`, { kind: "gone", id });
	for (const id of fresh.indexes) waiting.set(`index:${id}`, { kind: "index", id });
	if (waiting.size) sendSoon();
}

/** This device's backup is on Drive: the others can fetch it. */
export function ready() {
	publish(liveMessage("ready", me));
}

/** A sync finished. */
export function synced() {
	// What the sync brought in is known now, so it is never announced as this device's.
	trail.settle(state);
	// Signed in or out, backup turned on or off: open or close the line to match.
	follow();
	makeKey();
}

/** The first device to sync makes the key. After a sync, since only then is Drive known to be locked as this device locks. */
async function makeKey() {
	try {
		if (state.driveBackup && !(await currentKey()) && (await mayGo())) await askForKey({ make: true });
	} catch (e) {
		report("The key for live sync could not be made. Changes still go through Google Drive", e, { level: "warn", part: "Sync" });
	}
}

// ── Hearing ────────────────────────────────────────────────────────────────

let taking = Promise.resolve();

async function takeChange({ k, sealed }) {
	// Before the first whole sync, Drive's copy comes first.
	if (!state.synced || state.loadingNotes || !(await mayGo())) return;
	const key = await keyNamed(k);
	if (!key) return;
	const change = await openChange(key.cryptoKey, sealed);
	const remote = readChange(change, state);
	if (!remote) return;
	// From the Extensions API: a new card is filed under the day it was made by this device's
	// clock, and its op, still on Drive, is not made a second time (controllers/api-inbox.js).
	const fromApi = typeof change.file === "string" && change.file;
	const made = remote.notes.filter((n) => !state.notes.some((x) => x.id === n.id));
	if (fromApi && !change.over?.length) remote.notes = remote.notes.map((n) => (made.includes(n) ? { ...n, dayKey: dayKey(new Date(n.createdAt)) } : n));
	await holdLive();
	await markLive(remote.notes.map((n) => [n.id, n.updatedAt]));
	const { changed: count } = await mergeRemote(remote);
	// Again, now it is here: a sync that went up while it came in didn't have it.
	await holdLive();
	if (fromApi) await db.commit({ settings: [opsDone([change.file])] });
	clearTimeout(heldTimer);
	heldTimer = setTimeout(makeSure, HELD_WAIT_MS + 1000);
	// Known now, so it isn't sent back. Only these: an edit made here meanwhile still has to go.
	const came = new Set([...remote.notes, ...remote.indexes].map((x) => x.id));
	trail.settle({ notes: state.notes.filter((n) => came.has(n.id)), indexes: state.indexes.filter((x) => came.has(x.id)), ...(Object.keys(remote.deleted).length ? { deleted: state.deleted } : {}) });
	if (!count) return;
	// No faux card first (views/thread/arrivals.js): the whole card is here already.
	renderThread({ keepScroll: true });
	window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
	await showInReader(remote.notes);
	// A link saved by an app or agent: this device reads its page (controllers/link-cards.js).
	if (fromApi && made.length) import("./link-cards.js").then((m) => m.resolvePendingArticles()).catch(noted("New links could not be read", { part: "Sync" }));
	log("Synchronizer", "A change came in live from another device", { level: "routine" });
}

/** The open card shows the change too, unless someone is typing in it: then the save puts the two together. */
async function showInReader(notes) {
	const id = session.note?.id;
	if (!id || !notes.some((n) => n.id === id) || !reader.classList.contains("reader--open")) return;
	const at = document.activeElement;
	if (reader.contains(at) && at.matches("input, textarea, [contenteditable]:not([contenteditable='false'])")) return;
	const { openReader } = await import("./reader/index.js");
	await openReader(id, { tabId: session.tabId, refresh: true });
}

/** The device that made a change never said Drive has it: a sync looks, and sends it up (controllers/sync.js). */
async function makeSure() {
	if (await heldSince()) syncNow();
}

function heard(raw) {
	const msg = readLiveMessage(raw);
	if (!msg || msg.from === me) return;
	if (msg.kind === "change") {
		// In the order they came, one at a time.
		taking = taking.then(() => takeChange(msg)).catch(noted("A change from your other device could not be read. It comes from Google Drive instead", { part: "Sync" }));
		return;
	}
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
	trail = createTrail();
	trail.settle(state);
	document.addEventListener("visibilitychange", follow);
	window.addEventListener("online", follow);
	window.addEventListener("offline", follow);
	follow();
	// Once a visit: the key may have been made, or changed with the backup's password, on another device.
	if (wanted() && (await mayGo())) askForKey().catch(noted("The key for live sync could not be read", { part: "Sync" }));
}

/** Whether the line is open: then controllers/sync.js looks at Drive less often. */
export const liveOpen = () => isOpen();
