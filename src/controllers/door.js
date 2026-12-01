// The doorway's buttons (views/door.js draws it): its search box opens the
// Search pop-up like the side panel's, Notepad opens the editor, Surprise Me picks a card
// (controllers/surprise.js). And Display > Home backgrounds.
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { door, doorPeek, openDoor, setPeek } from "../views/door.js";
import { app } from "../views/elements.js";
import { dayKey } from "../utils/dates.js";

// Surprise Me glows until it is opened on a day, then rests in gray till the
// next day. It can still be opened as often as wanted. The day is kept here,
// not in surprise.js, since that file only comes down on the first press.
const OPENED_KEY = "sy-surprise-opened";

/** Glowing when Surprise Me hasn't been opened today, gray when it has. */
function paintSurprise() {
	let opened = false;
	try {
		opened = localStorage.getItem(OPENED_KEY) === dayKey(new Date());
	} catch (_) {
		/* no storage: it keeps glowing */
	}
	$("#door-surprise").classList.toggle("door__surprise--opened", opened);
}

function markSurpriseOpened() {
	try {
		localStorage.setItem(OPENED_KEY, dayKey(new Date()));
		localStorage.removeItem("sy-surprise-day"); // the old daily count, no longer used
	} catch (_) {
		/* fine: it is gray for this visit only */
	}
	$("#door-surprise").classList.add("door__surprise--opened");
}

export function initDoor() {
	openDoor();

	// The doorway's search box opens the same Search pop-up as the side panel's
	// Search (controllers/palette.js, loaded on the first point or tap).
	const doorSearch = $("#door-search");
	doorSearch.addEventListener("pointerenter", () => import("./palette.js"), { once: true });
	doorSearch.addEventListener("click", (e) => {
		e.stopPropagation();
		import("./palette.js").then((m) => m.openPalette());
	});
	// Notepad is both a doorway shortcut and the side panel's New note.
	for (const id of ["#door-notepad", "#tab-notepad"]) $(id).addEventListener("click", () => $("#editor-open").click());
	// Surprise Me's code comes down on its first press (the button breathes meanwhile).
	paintSurprise();
	// A new day while the app sat open: it glows again when the app comes back.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") paintSurprise();
	});
	$("#door-surprise").addEventListener("click", (e) => {
		const btn = e.currentTarget;
		markSurpriseOpened();
		btn.setAttribute("aria-busy", "true");
		import("./surprise.js").then(
			(m) => m.surprise(btn),
			() => {
				btn.removeAttribute("aria-busy");
				toast("Surprise Me needs the internet the first time");
			},
		);
	});
	// The eye in the bottom right corner: the background picture alone. A tap
	// anywhere on it (or Escape) brings home back.
	doorPeek.addEventListener("click", (e) => {
		e.stopPropagation();
		setPeek(!app.classList.contains("app--peek"));
	});
	door.addEventListener("click", () => setPeek(false));
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape") setPeek(false);
	});

	// The collection editor is only needed when the user opens it.
	$("#home-bg-row").addEventListener("click", () => {
		import("./home-backgrounds.js").then((m) => m.openBackgroundPicker()).catch((error) => {
			console.error("Could not open home backgrounds", error);
			toast("Could not open home backgrounds");
		});
	});
	$("#home-bg-file").addEventListener("change", (e) => {
		const input = e.currentTarget;
		const files = Array.from(input.files || []);
		input.value = "";
		if (!files.length) return;
		import("./home-backgrounds.js").then((m) => m.addBackgrounds(files)).catch((error) => {
			console.error("Could not add home backgrounds", error);
			toast("Could not add those backgrounds");
		});
	});
}
