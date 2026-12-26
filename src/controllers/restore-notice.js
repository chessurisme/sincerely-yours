// What a device says when its cards didn't all come from Google Drive
// (controllers/account.js: connectDrive): how many are here, that nothing is
// lost, and one button that does something about it.
import { state } from "../models/state.js";
import { hideSheet, tell, toast } from "../views/components/sheet.js";
import { sync } from "./sync.js";

const cards = (n) => `${n} card${n === 1 ? "" : "s"}`;

let open = false;
let waiting = false;

/** The app tries again by itself: when that works, the sheet goes and says so. */
function sayWhenDone() {
	if (waiting) return;
	waiting = true;
	const done = () => {
		if (state.syncStuck) return;
		window.removeEventListener("sy-backup-done", done);
		waiting = false;
		if (open) hideSheet(true);
		toast("All your cards are here");
	};
	window.addEventListener("sy-backup-done", done);
}

/** Connected, and the download stopped partway. */
export function tellPartHere({ offline = false } = {}) {
	sayWhenDone();
	const here = state.notes.length, left = state.cardsToCome;
	open = true;
	tell({
		title: left ? `${cards(left)} still to come` : "Your cards aren't here yet",
		text: `${here ? `${cards(here)} ${here === 1 ? "is" : "are"} here. ` : ""}Nothing is lost. ${offline ? "The internet dropped" : "Google Drive stopped partway"}, and the app keeps trying while it is open.`,
		cta: "Try again now",
		onCta: async () => {
			open = false;
			toast("Getting your cards…");
			await sync();
			if (state.syncStuck && !state.syncWaits && !state.needsSignIn) tellPartHere({ offline: state.offline });
		},
		other: "Close",
		onClose: () => (open = false),
	});
}

/** Signed in, and this Google account has no backup: most often it is the other account. */
export function tellNoBackup(useAnother) {
	tell({
		title: "No cards in this account",
		text: "This Google account has no backup yet. If you expected your cards, they may be in your other Google account.",
		cta: "Use another account",
		onCta: useAnother,
		other: "Start fresh here",
	});
}
