import { byActivity } from "../models/note.js";
import { state } from "../models/state.js";
import { isSettingsPath } from "../models/tabs.js";
import { tileEl } from "./cards/card.js";
import { door } from "./door.js";
import { copyOf } from "./pane-copies.js";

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
function copyCards() {
	const app = document.getElementById("app");
	const thread = document.getElementById("thread");
	const width = thread.clientWidth;
	const { el, restore } = copyOf(thread);
	// The search row heads the cards only while they are in front.
	if (!el.querySelector(".topbar")) el.prepend(copyOf(document.querySelector("#app .topbar")).el);
	const box = document.createElement("div");
	box.className = app.className;
	box.classList.remove("app--door", "app--canvas");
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

// An Index as it was left: its page is one page for every Index, so each keeps a copy.
const indexCopies = new Map(); // path -> copy
const indexPage = (path) => document.querySelector(`#app .page--open[data-page="${path.startsWith("index/") ? "index/detail" : path}"]`);

/** Leaves a copy of what the live workspace shows at `path` for the pane it is moving away from. */
export function copyWorkspace(path) {
	if (path === "cards") {
		if (document.getElementById("app").classList.contains("app--cards")) copyCards();
		return;
	}
	if (path !== "index" && path !== "orbit" && !path.startsWith("index/")) return;
	const page = indexPage(path);
	if (!page) return;
	const { el, restore } = copyOf(page);
	const box = document.createElement("div");
	box.className = "pane-page pane-index";
	box.inert = true;
	box.append(el);
	box.restore = restore;
	box.top = page.scrollTop;
	indexCopies.set(path, box);
}

// The Index back in focus goes to where it was left: another Index may have used the page since.
let returning = "";
/** The pane coming into focus shows `path`: its place is given back once its page is drawn. */
export const returnToIndex = (path) => (returning = path);
export function restoreIndexPlace(path) {
	const copy = returning === path && indexCopies.get(path);
	returning = "";
	const page = copy && indexPage(path);
	if (page) page.scrollTop = copy.top;
}

/** Copies of Indexes no tab shows anymore are let go. */
export function dropIndexCopies(paths) {
	for (const path of indexCopies.keys()) if (!paths.has(path)) indexCopies.delete(path);
}

/** The visible content of a workspace when the live workspace is in another pane. */
export function workspacePreview(path) {
	if (isSettingsPath(path)) return settingsPreview(path);
	if (indexCopies.has(path)) return indexCopies.get(path);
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
