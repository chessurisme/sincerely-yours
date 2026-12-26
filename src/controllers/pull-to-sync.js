// Pull to sync: drag the thread down while it is at the top. Past the
// threshold, letting go syncs with Google Drive; the star spins until it is done.
import { problemToast } from "../models/problems.js";
import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { editor } from "../views/composer/elements.js";
import { home, thread } from "../views/elements.js";
import { pull, PULL_MAX, PULL_TRIGGER, releasePull, setPull } from "../views/thread/pull-to-sync.js";
import { cancelPress } from "./lift-menu.js";
import { sync } from "./sync.js";
import { haptic } from "../utils/haptics.js";

async function endPull() {
	if (!pull.active) return;
	pull.active = false;
	const fired = pull.dist >= PULL_TRIGGER * 0.92;
	pull.dist = 0;
	if (!fired) {
		releasePull(0);
		return;
	}
	if (!state.driveBackup) {
		releasePull(0);
		toast("Turn on Google Drive backup (Settings > Data) to sync");
		return;
	}
	if (!navigator.onLine) {
		releasePull(0);
		toast("You are offline. Your notes will sync when you are back online.");
		return;
	}
	await refreshFromDrive();
}

/** Syncs with Drive while the pull-to-sync star spins. Used by the pull
 *  gesture and on every fresh app open ({ onOpen: true }), which stays quiet
 *  unless something actually changed or needs the user's attention. */
export async function refreshFromDrive({ onOpen = false } = {}) {
	if (pull.busy) return;
	pull.busy = true;
	// The page goes back to its place at once (nothing is held down while the
	// sync runs): the star turns on its own in the corner, behind the top bar.
	releasePull(0);
	home.classList.add("home--syncing");
	const started = Date.now();
	haptic("press");
	const { ok, changed, problem } = await sync();
	// Let the spin read as a spin even when the sync is instant.
	await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - started))));
	home.classList.remove("home--syncing");
	releasePull(0);
	pull.busy = false;
	if (!ok && state.needsSignIn) toast("Sign in with Google again (Profile > Log-in/Sign up) to keep syncing.");
	else if (!ok && problem && !onOpen) toast(problemToast(problem), 8000);
	else if (!ok && !onOpen) toast(state.syncWaits === "loss" ? "The sync waits for your answer about cards that would be removed." : "Google Drive is still changing. The sync will run again soon.");
	else if (changed) toast(`Synced ${changed} note${changed === 1 ? "" : "s"}`);
	else if (!onOpen) toast("Up to date");
}

export function initPullToSync() {
	thread.addEventListener(
		"touchstart",
		(e) => {
			if (pull.busy || e.touches.length !== 1 || thread.scrollTop > 0 || editor.classList.contains("editor--open")) return;
			pull.startY = e.touches[0].clientY;
			pull.startX = e.touches[0].clientX;
			pull.dist = 0;
			pull.active = true;
		},
		{ passive: true },
	);

	thread.addEventListener(
		"touchmove",
		(e) => {
			if (!pull.active) return;
			const dy = e.touches[0].clientY - pull.startY;
			const dx = e.touches[0].clientX - pull.startX;
			if (dy <= 0 || thread.scrollTop > 0 || (pull.dist === 0 && Math.abs(dx) > dy)) {
				if (pull.dist) setPull(0);
				pull.active = pull.dist > 0;
				pull.dist = 0;
				return;
			}
			if (e.cancelable) e.preventDefault(); // keep the page itself from bouncing
			cancelPress();
			home.classList.remove("home--pull-release");
			// Rubber-band: the further you pull, the slower it follows.
			pull.dist = PULL_MAX * (1 - Math.exp(-dy / (PULL_MAX * 1.6)));
			setPull(pull.dist);
		},
		{ passive: false },
	);
	thread.addEventListener("touchend", endPull);
	thread.addEventListener("touchcancel", endPull);
}
