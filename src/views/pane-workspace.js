import { byActivity } from "../models/note.js";
import { boxNotes, findBox, orderBoxes } from "../models/shelf.js";
import { state } from "../models/state.js";
import { isSettingsPath } from "../models/tabs.js";
import { tileEl } from "./cards/card.js";
import { door } from "./door.js";
import { copyOf } from "./pane-copies.js";
import { boxFaceEl } from "./shelf.js";

const PREVIEW_LIMIT = 24;

/** A copy of the Settings page `path` shows (its rows, as they are now), or null. */
function settingsPreview(path) {
	const page = document.querySelector(`.page[data-page="${CSS.escape(path.split("/")[0])}"]`);
	if (!page) return null;
	const preview = document.createElement("div");
	preview.inert = true;
	preview.className = "pane-page";
	const copy = page.cloneNode(true);
	copy.classList.add("page--open");
	copy.removeAttribute("aria-hidden");
	copy.removeAttribute("id");
	copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
	// What was being typed stays with the page itself; the copy is only seen.
	copy.querySelectorAll("input, textarea").forEach((el) => el.setAttribute("tabindex", "-1"));
	preview.append(copy);
	return preview;
}

// The cards as they were left: the same layout at the same place, not another one.
let cardsCopy = null; // { el, notes, width, restore }
let copying = 0;

/** Copies the cards as they stand (they are drawn even while another view is in front). */
export function copyCards() {
	const app = document.getElementById("app");
	const thread = document.getElementById("thread");
	const width = thread.clientWidth;
	const { el, restore } = copyOf(thread);
	// The search row heads the cards only while they are in front.
	if (!el.querySelector(".topbar")) el.prepend(copyOf(document.querySelector("#app .topbar")).el);
	const box = document.createElement("div");
	box.className = app.className;
	box.classList.remove("app--door", "app--shelf", "app--canvas");
	box.classList.add("app--cards", "pane-cards");
	box.inert = true;
	box.append(el);
	box.restore = () => {
		// Drawn for a pane of another width: scaled to this one.
		const room = box.clientWidth;
		if (room && width && Math.abs(room - width) > 12) el.style.zoom = String(room / width);
		restore();
	};
	cardsCopy = { el: box, notes: state.notes };
	return box;
}

/** A card was added or changed since: the copy is taken again once the cards have settled. */
function copyCardsSoon() {
	clearTimeout(copying);
	copying = setTimeout(() => {
		const old = cardsCopy?.el;
		if (!old?.isConnected) return;
		const next = copyCards();
		old.replaceWith(next);
		next.restore();
	}, 350);
}

/** The visible content of a workspace when the live workspace is in another pane. */
export function workspacePreview(path) {
	if (isSettingsPath(path)) return settingsPreview(path);
	if (path === "cards" && cardsCopy) {
		if (cardsCopy.notes !== state.notes) copyCardsSoon();
		return cardsCopy.el;
	}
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
