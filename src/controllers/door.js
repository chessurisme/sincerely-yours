// The doorway's buttons (views/door.js draws it): Notepad opens the editor,
// Surprise Me picks a card (controllers/surprise.js), "Your cards" scrolls
// to them. And Display > Cards under the search and Home backgrounds.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { applyDoor, door, doorHeight, doorMore, doorPeek, openDoor, placeBar, setPeek, syncDoor } from "../views/door.js";
import { app, thread } from "../views/elements.js";
import { reduceMotion } from "../utils/motion.js";
import { renderThread } from "../views/thread/thread.js";

export function initDoor() {
	openDoor();
	window.addEventListener("resize", () => placeBar({ still: true }));

	// The doorway's search box: the search row heads the cards, so a tap goes there and puts the cursor in it.
	$("#door-search").addEventListener("click", (e) => {
		e.stopPropagation();
		$("#search").focus({ preventScroll: true });
		thread.scrollTo({ top: doorHeight(), behavior: reduceMotion.matches ? "auto" : "smooth" });
	});
	// Notepad is both a doorway shortcut and the first tab in the bar at the foot.
	for (const id of ["#door-notepad", "#tab-notepad"]) $(id).addEventListener("click", () => $("#editor-open").click());
	// Surprise Me's code comes down on its first press (the button breathes meanwhile).
	$("#door-surprise").addEventListener("click", (e) => {
		const btn = e.currentTarget;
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
	doorMore.addEventListener("click", () => {
		thread.scrollTo({ top: doorHeight(), behavior: reduceMotion.matches ? "auto" : "smooth" });
	});

	// Display > Cards under the search.
	$("#toggle-home-scroll").addEventListener("click", async () => {
		state.homeScroll = !state.homeScroll;
		applyDoor();
		await db.setSetting("homeScroll", state.homeScroll);
		renderThread();
		syncDoor();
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
