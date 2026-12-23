// The panes out of focus, each in its column (index.html #panes): the live
// workspace, a card drawn to read (views/pane-card.js), or the name of a place
// that needs the live workspace. A click on a pane puts it
// in focus (controllers/strip.js). A pane is drawn again only when its card
// changes; its scroll stays. Between each two panes, a line to drag
// (.pane-gap, controllers/strip.js) moves the room between them.
import { state } from "../models/state.js";
import { parkedEdits } from "../models/composer-session.js";
import { readerPositions } from "../models/reader-session.js";
import { isSettingsPath, tabIn } from "../models/tabs.js";
import { $ } from "./dom.js";
import { drawPaneCard } from "./pane-card.js";
import { holdPane, readerCopy, refreshCopyNames } from "./pane-copies.js";
import { workspacePreview } from "./pane-workspace.js";

export const panesEl = $("#panes");
const PLACE = { home: "Home", cards: "Cards", shelf: "Shelf", canvas: "Canvas", index: "Index" };
const drawn = new Map(); // pane id -> what it shows, as last drawn

function placeEl(path) {
	const box = document.createElement("div");
	box.className = "pane__place";
	const name = document.createElement("p");
	name.className = "pane__place-name";
	name.textContent = PLACE[path] || (path.startsWith("shelf/") ? "A box" : path.startsWith("canvas/") ? "A canvas" : path.startsWith("index/") ? "An Index" : "This card isn't here anymore");
	box.append(name);
	return box;
}

/** Draws the panes that aren't in focus (nothing changes for one that shows the same as before). */
export function drawPanes(tabs, spans, workspaceId, mounted, { hold = false } = {}) {
	const keep = new Set();
	drawGaps(spans);
	tabs.panes.forEach((p, i) => {
		if (p.id === tabs.focus || mounted.has(p.id)) return;
		keep.add(p.id);
		const tab = tabIn(p);
		const workspace = p.id === workspaceId;
		const note = tab.path.startsWith("note/") ? state.notes.find((n) => n.id === tab.path.slice(5)) : null;
		const edit = parkedEdits.get(tab.id);
		const copy = edit ? null : readerCopy(tab.id, note);
		let el = panesEl.querySelector(`[data-pane-id="${CSS.escape(p.id)}"]`);
		if (!el) {
			el = document.createElement("section");
			el.className = "pane";
			el.dataset.paneId = p.id;
			el.tabIndex = 0;
			panesEl.append(el);
		}
		el.style.setProperty("--pane-x", String(spans[i].x));
		el.style.setProperty("--pane-f", String(spans[i].f));
		el.classList.toggle("pane--workspace", workspace);
		const homePreview = !workspace && tab.path === "home";
		el.classList.toggle("pane--home-preview", homePreview);
		el.classList.toggle("pane--card", !workspace && !!(note || edit));
		el.classList.toggle("pane--page", !workspace && !note && !edit && isSettingsPath(tab.path));
		el.setAttribute("aria-label", edit ? `Editing ${edit.title || "a note"}` : note ? `Pane: ${note.title || "a card"}. Click to work in it` : "Pane. Click to work in it");
		const sig = workspace ? "workspace" : edit || copy || (note ? `${tab.id}:${note.id}@${note.updatedAt}` : `place:${tab.path}`);
		const previous = drawn.get(p.id);
		const preview = !workspace && !note;
		if (copy && previous?.sig === copy && previous.notes !== state.notes) refreshCopyNames(copy);
		if (previous?.sig === sig && (!preview || (previous.notes === state.notes && previous.boxes === state.boxes))) return;
		drawn.set(p.id, { sig, notes: state.notes, boxes: state.boxes });
		if (workspace) el.replaceChildren();
		else if (edit?.preview) {
			el.replaceChildren(edit.preview);
			edit.preview.querySelector(".editor__body").scrollTop = edit.scrollTop;
		}
		else if (copy) {
			refreshCopyNames(copy);
			el.replaceChildren(copy.el);
			copy.restore();
		}
		else if (edit || note) {
			const card = document.createElement("article");
			card.className = "pane-card";
			drawPaneCard(card, edit ? { ...edit.note, id: tab.id, title: edit.title, body: edit.body, createdAt: edit.when.toISOString(), attachments: edit.files } : note);
			el.replaceChildren(card);
			const position = readerPositions.get(tab.id);
			el.scrollTop = edit ? edit.scrollTop : position?.id === note.id ? position.top : 0;
		} else {
			const shown = workspacePreview(tab.path) || placeEl(tab.path);
			el.replaceChildren(shown);
			shown.restore?.();
			// A Settings page copied as it was left: scrolled to the same rows.
			const copy = el.querySelector(".pane-page > .page");
			const live = copy && document.querySelector(`#app .page[data-page="${CSS.escape(copy.dataset.page)}"]`);
			if (live) copy.scrollTop = live.scrollTop;
		}
	});
	for (const el of [...panesEl.querySelectorAll(".pane:not(.pane--held)")]) {
		if (keep.has(el.dataset.paneId)) continue;
		const id = el.dataset.paneId;
		drawn.delete(id);
		// The pane coming into focus: its card stays on top until the reader has drawn its own.
		if (hold && id === tabs.focus && el.matches(".pane--card") && !el.querySelector(".pane-editor-preview")) holdPane(el);
		else el.remove();
	}
}

/**
 * The lines between panes, one between each two: a separator that drags,
 * or moves with the arrow keys, and goes back to equal widths on a double-click.
 */
function drawGaps(spans) {
	const gaps = [...panesEl.querySelectorAll(".pane-gap")];
	for (let i = 1; i < spans.length; i++) {
		let gap = gaps[i - 1];
		if (!gap) {
			gap = document.createElement("div");
			gap.className = "pane-gap";
			gap.tabIndex = 0;
			gap.setAttribute("role", "separator");
			gap.setAttribute("aria-orientation", "vertical");
			gap.setAttribute("aria-label", "Resize panes");
			gap.title = "Drag to resize. Double-click for equal widths";
			gap.setAttribute("aria-valuemin", "0");
			gap.setAttribute("aria-valuemax", "100");
			panesEl.append(gap);
		}
		gap.dataset.gap = String(i - 1);
		if (!gap.classList.contains("pane-gap--dragging")) gap.style.setProperty("--gap-x", String(spans[i].x));
		gap.setAttribute("aria-valuenow", String(Math.round(spans[i].x * 100)));
	}
	for (const extra of gaps.slice(Math.max(0, spans.length - 1))) extra.remove();
}
