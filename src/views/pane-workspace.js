import { byActivity } from "../models/note.js";
import { state } from "../models/state.js";
import { isSettingsPath } from "../models/tabs.js";
import { tileEl } from "./cards/card.js";
import { door } from "./door.js";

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

/** The visible content of a workspace when the live workspace is in another pane. */
export function workspacePreview(path) {
	if (isSettingsPath(path)) return settingsPreview(path);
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
	if (path !== "cards") return null;
	preview.className = "pane-workspace-preview";
	const title = document.createElement("h2");
	title.className = "page__title";
	title.textContent = "Your cards";
	const grid = document.createElement("div");
	grid.className = "pane-workspace-preview__grid";
	grid.append(...state.notes.slice().sort(byActivity).slice(0, PREVIEW_LIMIT).map(tileEl));
	if (!grid.childElementCount) {
		const empty = document.createElement("p");
		empty.className = "pane-workspace-preview__empty";
		empty.textContent = "You don’t have any cards yet.";
		grid.append(empty);
	}
	preview.append(title, grid);
	return preview;
}
