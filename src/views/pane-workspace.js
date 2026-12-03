import { byActivity } from "../models/note.js";
import { boxNotes, findBox, orderBoxes } from "../models/shelf.js";
import { state } from "../models/state.js";
import { tileEl } from "./cards/card.js";
import { door } from "./door.js";
import { boxFaceEl } from "./shelf.js";

const PREVIEW_LIMIT = 24;

/** The visible content of a workspace when the live workspace is in another pane. */
export function workspacePreview(path) {
	const preview = document.createElement("div");
	preview.inert = true;
	if (path === "home") {
		preview.className = "pane-home app--door";
		const copy = door.cloneNode(true);
		copy.removeAttribute("id");
		copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
		preview.append(copy);
		return preview;
	}
	const box = path.startsWith("shelf/") ? findBox(path.slice(6)) : null;
	if (path !== "cards" && path !== "shelf" && !box) return null;
	preview.className = "pane-workspace-preview";
	const title = document.createElement("h2");
	title.className = "page__title";
	title.textContent = box?.name || (path === "shelf" ? "Shelf" : "Your cards");
	const grid = document.createElement("div");
	grid.className = "pane-workspace-preview__grid";
	if (path === "shelf") grid.append(...orderBoxes(state.boxes).slice(0, PREVIEW_LIMIT).map((item) => boxFaceEl(item, 140)));
	else {
		const notes = box ? boxNotes(box) : state.notes;
		grid.append(...notes.slice().sort(byActivity).slice(0, PREVIEW_LIMIT).map(tileEl));
	}
	if (!grid.childElementCount) {
		const empty = document.createElement("p");
		empty.className = "shelf__empty";
		empty.textContent = box ? "This box is empty." : path === "shelf" ? "Your shelf is empty." : "You don’t have any cards yet.";
		grid.append(empty);
	}
	preview.append(title, grid);
	return preview;
}
