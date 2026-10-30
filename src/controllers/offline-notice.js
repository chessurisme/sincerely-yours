// The first time a save stays on this device, one explanation of the dashed
// edge. People close things on autopilot, so it only counts as read once it has
// stayed on screen for READ_MS. Closed sooner, it comes back on the next offline
// save: not straight away, where it would look like the X didn't work.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { isUnsynced } from "../models/sync-status.js";
import { isSheetOpen, showSheet } from "../views/components/sheet.js";

const READ_MS = 2000;
const SETTLE_MS = 700; // the save lands and the thread redraws first
const WAIT_MS = 1000;

let waiting = false;

const wanted = () => !state.dashNoticeSeen && state.driveBackup && state.offline && state.notes.some(isUnsynced);

/** Notes autosave while they're typed: this must never land mid-sentence. */
function isTyping() {
	const el = document.activeElement;
	return !!el && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

/** Time on screen, not on the clock: a hidden app reads nothing. */
function visibleTimer() {
	let total = 0;
	let from = document.hidden ? 0 : Date.now();
	const onChange = () => {
		if (document.hidden) {
			if (from) total += Date.now() - from;
			from = 0;
		} else from = Date.now();
	};
	document.addEventListener("visibilitychange", onChange);
	return () => {
		document.removeEventListener("visibilitychange", onChange);
		return total + (from ? Date.now() - from : 0);
	};
}

function show() {
	const sample = Object.assign(document.createElement("span"), { className: "dash-sample", textContent: "A card that's still on its way" });
	const shownFor = visibleTimer();
	showSheet({
		title: "About the dashed edge",
		text: "A dashed edge means this card is saved on this device but hasn't reached Google Drive yet. It'll go up when you're back online.",
		content: sample,
		actions: [{ label: "Got it", style: "dark" }],
	});
	// Every way of closing a sheet passes here. If another sheet replaced this one, it wasn't read.
	document.addEventListener(
		"sheet:closed",
		() => {
			const ms = shownFor();
			if (!sample.isConnected || ms < READ_MS) return;
			state.dashNoticeSeen = true;
			db.setSetting("dashNoticeSeen", true);
		},
		{ once: true },
	);
}

export function explainDashes() {
	if (waiting || !wanted()) return;
	waiting = true;
	const tick = () => {
		if (!wanted()) {
			waiting = false;
			return;
		}
		if (isTyping() || document.hidden || isSheetOpen()) {
			setTimeout(tick, WAIT_MS);
			return;
		}
		waiting = false;
		show();
	};
	setTimeout(tick, SETTLE_MS);
}
