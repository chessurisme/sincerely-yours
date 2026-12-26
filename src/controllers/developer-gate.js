// The way in to Developer settings: five quick taps on the About page's logo
// show (or hide) a "Developer" row at the foot of Settings. Only this gate is
// part of the app's first load; the page itself (controllers/developer.js)
// comes down when it's opened.
import { report } from "../models/problems.js";
import { devMode, setDevMode } from "../models/dev-mode.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";

const TAPS = 5; // on the About logo
const TAP_GAP_MS = 600; // each within this long of the one before

/**
 * Shows the Developer row in Settings, Settings > Data's Bring back deleted
 * cards and the Trash's Bring back older, while Developer settings are on.
 */
export function paintDeveloperRow() {
	document.getElementById("row-bring-back-item").hidden = !devMode();
	document.getElementById("trash-bring-back").hidden = !devMode();
	const rows = $("#settings-rows > ul:last-child");
	let li = document.getElementById("dev-row");
	if (!devMode()) {
		li?.remove();
		return;
	}
	if (li) return;
	li = document.createElement("li");
	li.id = "dev-row";
	li.innerHTML = `<button class="row" type="button" data-nav="developer"><svg class="icon icon--16"><use href="#i-code" /></svg><span class="row__label">Developer</span><svg class="icon icon--16 row__arrow"><use href="#i-arrow-right" /></svg></button>`;
	rows.append(li);
}

/** Settings > Recovery: its code comes down the first time. */
export function openRecoveryPage() {
	import("./recovery.js").then((m) => m.renderRecoveryPage()).catch((e) => { report("The Recovery page could not open", e, { part: "App" }); toast("Recovery needs the internet the first time"); });
}

/** The Developer page, or one of its volumes: its code comes down the first time. */
export function openDeveloperPage(path) {
	import("./developer.js").then((m) => m.renderDeveloperPage(path)).catch((e) => { report("The Developer page could not open", e, { level: "warn", part: "App" }); toast("Developer settings need the internet the first time"); });
}

export function initDeveloperGate() {
	paintDeveloperRow();
	let taps = 0;
	let last = 0;
	document.querySelector(".about__logo").addEventListener("click", () => {
		const now = Date.now();
		taps = now - last < TAP_GAP_MS ? taps + 1 : 1;
		last = now;
		if (taps < TAPS) return;
		taps = 0;
		setDevMode(!devMode());
		paintDeveloperRow();
		toast(devMode() ? "Developer settings are on: look at the foot of Settings" : "Developer settings are hidden");
	});
}
