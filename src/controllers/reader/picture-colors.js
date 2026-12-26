import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
// A picture card's color circles (views/reader/content.js): a tap copies one
// color; a right-click or long press on them (or the picture) offers to make a palette card of
// them all, copy them, or share them.
import { uid } from "../../models/db.js";
import { dayKey } from "../../utils/dates.js";
import { inkOn } from "../../utils/palette.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { readerBody } from "../../views/reader/elements.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

async function copy(text, said) {
	try {
		await navigator.clipboard.writeText(text);
		toast(said);
	} catch (e) {
		report("A color could not be copied", e, { level: "warn", part: "Copy" });
		toast("Could not copy on this browser");
	}
}

export async function makePaletteCard(colors) {
	const now = new Date();
	const note = {
		id: uid(),
		title: "",
		body: colors.join(", "),
		createdAt: now.toISOString(),
		updatedAt: now.toISOString(),
		dayKey: dayKey(now),
	};
	await saveNoteChange(note);
	renderThread();
	markDirty({ now: true });
	toast("Palette card made");
}

function share(colors) {
	const text = colors.join(", ");
	if (navigator.share) navigator.share({ title: "Colors", text }).catch(() => {});
	else copy(text, "Colors copied, ready to share");
}

function colorMenu(row) {
	const colors = (row.dataset.colors || "").split(",").filter(Boolean);
	if (!colors.length) return;
	const strip = document.createElement("div");
	strip.className = "pic-colors-sheet";
	for (const c of colors) {
		const chip = document.createElement("span");
		chip.className = "pic-colors-sheet__chip";
		chip.style.setProperty("--c", c);
		chip.style.setProperty("--ink-on", inkOn(c));
		chip.textContent = c;
		strip.append(chip);
	}
	showSheet({
		title: "Colors in this picture",
		content: strip,
		actions: [
			{ label: "Make a palette card", style: "dark", onClick: () => makePaletteCard(colors) },
			{ label: "Copy colors", style: "outline", onClick: () => copy(colors.join(", "), "Colors copied") },
			{ label: "Share", style: "outline", onClick: () => share(colors) },
		],
	});
}

export function initReaderPictureColors() {
	// In the card's text, and on a product's options.
	for (const root of [readerBody, document.getElementById("reader-options")]) wirePictureColors(root);
}

function wirePictureColors(root) {
	root.addEventListener("click", (e) => {
		const dot = e.target.closest(".pic-colors__dot");
		if (!dot) return;
		e.stopImmediatePropagation();
		copy(dot.dataset.color, `Copied ${dot.dataset.color}`);
	});
	root.addEventListener("contextmenu", (e) => {
		// The circles, or the picture they belong to.
		const row = e.target.closest(".pic-colors") || e.target.closest(".pic")?.querySelector(".pic-colors");
		if (!row) return;
		e.preventDefault();
		e.stopPropagation();
		colorMenu(row);
	});
}
