// The doorway's buttons (views/door.js draws it): Notepad opens the editor,
// Surprise Me picks a card (controllers/surprise.js), "Your cards" scrolls
// to them. And Display > Cards under the search and Home background.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { applyDoor, doorHeight, doorMore, openDoor, placeBar, syncDoor } from "../views/door.js";
import { thread } from "../views/elements.js";
import { reduceMotion } from "../utils/motion.js";
import { renderThread } from "../views/thread/thread.js";

// A background is kept small enough to travel with the backup: its longer
// side at most this many pixels, and under BG_MAX_CHARS as a data: address.
const BG_SIDES = [1600, 1200, 900];
const BG_MAX_CHARS = 700 * 1024;

/** A picture as a JPEG data: address small enough to keep and sync, or "" when it can't be read. */
async function backgroundFrom(file) {
	let bitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch (_) {
		return "";
	}
	let out = "";
	for (const side of BG_SIDES) {
		const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		out = canvas.toDataURL("image/jpeg", 0.8);
		if (out.length <= BG_MAX_CHARS) break;
	}
	bitmap.close?.();
	return out.length <= BG_MAX_CHARS ? out : "";
}

async function setBackground(url) {
	state.homeBackground = url;
	await db.setSetting("homeBackground", url);
	applyDoor();
}

export function initDoor() {
	openDoor();
	window.addEventListener("resize", () => placeBar({ still: true }));

	$("#door-notepad").addEventListener("click", () => $("#editor-open").click());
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

	// Display > Home background: pick a photo, or take it off.
	const file = $("#home-bg-file");
	$("#home-bg-row").addEventListener("click", () => {
		showSheet({
			title: "Home background",
			text: state.homeBackground ? "A photo sits behind the first screen of home, on every device you sign in on." : "Put a photo behind the first screen of home. It goes with your backup, so every device you sign in on shows it.",
			actions: [
				{ label: state.homeBackground ? "Choose another photo" : "Choose a photo", style: "dark", onClick: () => file.click() },
				...(state.homeBackground
					? [
							{
								label: "Remove the photo",
								style: "outline",
								onClick: async () => {
									await setBackground("");
									toast("Background removed");
								},
							},
						]
					: []),
				{ label: "Cancel", style: "white" },
			],
		});
	});
	file.addEventListener("change", async () => {
		const picked = file.files && file.files[0];
		file.value = "";
		if (!picked) return;
		const url = await backgroundFrom(picked);
		if (!url) {
			toast("That picture couldn't be used. Try another one");
			return;
		}
		await setBackground(url);
		toast("Saved as your home background");
	});
}
