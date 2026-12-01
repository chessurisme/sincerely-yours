// The doorway's buttons (views/door.js draws it): its search box opens Cards
// ready to type, Notepad opens the editor, Surprise Me picks a card
// (controllers/surprise.js). And Display > Home backgrounds.
import { toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { door, doorPeek, openDoor, setPeek } from "../views/door.js";
import { app } from "../views/elements.js";
import { openCardsSearch } from "./router.js";

export function initDoor() {
	openDoor();

	// The doorway's search box: Cards opens with the cursor in its search row.
	$("#door-search").addEventListener("click", (e) => {
		e.stopPropagation();
		openCardsSearch();
	});
	// Notepad is both a doorway shortcut and the side panel's New note.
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
