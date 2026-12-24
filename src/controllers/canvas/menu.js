// The Canvas's "…" menu.
import { cv } from "../../models/canvas-session.js";
import { ICONS } from "../../views/canvas/icons.js";
import { closePopMenu, openPopMenu } from "../../views/components/pop-menu.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { phone } from "../../views/media-queries.js";
import { elsById, folded } from "./core.js";
import { exportPicture } from "./io.js";
import { openCode } from "./code.js";
import { openDrawer } from "./drawer.js";
import { loadFold, startPresent } from "./late.js";
import { newCanvas, saveAsCard } from "./open.js";
import { addPage, deletePage, renamePage } from "./pages.js";
import { closePops } from "./panels.js";

// The same small menu as a card's in the side panel (views/components/pop-menu.js):
// short rows with a key letter, lines between groups, arrows to move, Escape to close.
function menuItems() {
	const card = !!cv.noteId;
	return [
		{ id: "new", label: "New canvas", key: "N" },
		card ? { id: "show-card", label: "Saved as a card", value: "✓", key: "S" } : { id: "save-card", label: "Save as a card", key: "S" },
		"-",
		{ id: "add-card", label: "Add a card…", key: "A" },
		{ id: "components", label: "Components…", key: "C" },
		{ id: "code", label: "Code (picture ↔ code)", key: "D" },
		{ id: "present", label: "Present", key: "P", title: "Alt+P" },
		// Folding, when something on the page has lines leaving it.
		...([...folded().sides.keys()].some((id) => elsById().get(id)?.type !== "frame")
			? [
					{ id: "fold-all", label: "Collapse all", key: "L" },
					{ id: "open-all", label: "Expand all", key: "E" },
				]
			: []),
		"-",
		{ id: "export-png", label: "Export page as PNG", key: "G" },
		{ id: "export-svg", label: "Export page as SVG", key: "V" },
		"-",
		{ id: "new-page", label: "New page", key: "W" },
		{ id: "rename-page", label: "Rename page", key: "R" },
		{ id: "delete-page", label: "Delete page", key: "X", danger: true },
	];
}

// The phone's sheet has room for an icon by each row (views/components/menu-sheet.js).
const MENU_ICON = { new: "newPage", "save-card": "card", "show-card": "card", "add-card": "open", components: "component", code: "code", present: "fullscreen", "fold-all": "fold", "open-all": "unfold", "export-png": "image", "export-svg": "download", "new-page": "newPage", "rename-page": "pen", "delete-page": "trash" };
const menuRows = () => menuItems().map((i) => (i === "-" || !phone.matches ? i : { ...i, svg: ICONS[MENU_ICON[i.id]] }));

let menuClosedAt = 0;
export function toggleMenu(force) {
	const btn = $("#cv-menu-btn");
	const open = force ?? btn.getAttribute("aria-expanded") !== "true";
	if (!open) {
		closePopMenu();
		btn.setAttribute("aria-expanded", "false");
		return;
	}
	closePops();
	btn.setAttribute("aria-expanded", "true");
	openPopMenu({
		items: menuRows(),
		anchor: btn,
		label: "Canvas",
		onClose: () => {
			menuClosedAt = performance.now();
			btn.setAttribute("aria-expanded", "false");
		},
		onPick: onMenu,
	});
}

async function onMenu(id) {
	switch (id) {
		case "new":
			return newCanvas();
		case "save-card":
			return saveAsCard();
		case "show-card":
			return toast("This canvas is a card: it saves itself, and is in Cards");
		case "add-card":
			return openDrawer("cards");
		case "components":
			return openDrawer("components");
		case "picture":
			return $("#cv-file").click();
		case "present":
			return startPresent();
		case "code":
			return openCode();
		case "fold-all":
			return (await loadFold()).foldAll(true);
		case "open-all":
			return (await loadFold()).foldAll(false);
		case "export-png":
			return exportPicture("png", { all: true });
		case "export-svg":
			return exportPicture("svg", { all: true });
		case "new-page":
			return addPage();
		case "rename-page":
			return renamePage();
		case "delete-page":
			return deletePage();
	}
}

/** Hears the "…" button. */
export function initMenu() {
	$("#cv-menu-btn").addEventListener("click", (e) => {
		e.stopPropagation();
		// A tap on the button while the menu is open closes it (the menu closed itself on the press, just before).
		if (performance.now() - menuClosedAt < 300) return;
		toggleMenu();
	});
}
