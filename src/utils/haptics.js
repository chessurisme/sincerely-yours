// A small buzz under the finger on a phone, for the moments that matter: a
// press that lifts a card, a tick, a save, a delete, a pull that syncs. It
// uses the Vibration API, so it works where the phone allows it (Android
// browsers and installed apps); elsewhere (iPhone, computers) it does
// nothing. Only on touch screens, and never when the person turned it off
// (`localStorage["sy-haptics"] = "off"`).

const PATTERNS = {
	// A finger held long enough: a card lifts, a pin starts to move.
	press: 12,
	// A light tap: a tick, a chip picked.
	tap: 8,
	// Something kept: a note saved, a share stored.
	success: [10, 40, 14],
	// Something taken away: a card to the Trash.
	warning: [18, 50, 18],
};

const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

function allowed() {
	try {
		return localStorage.getItem("sy-haptics") !== "off";
	} catch (_) {
		return true;
	}
}

/** A buzz of the given kind ("press", "tap", "success", "warning"); a no-op where phones can't. */
export function haptic(kind = "tap") {
	if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
	if (!touch() || !allowed()) return;
	try {
		navigator.vibrate(PATTERNS[kind] ?? PATTERNS.tap);
	} catch (_) {
		/* blocked by the browser (no user gesture yet): nothing to do */
	}
}
