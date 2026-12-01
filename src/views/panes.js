// The panes out of focus, each in its column (index.html #panes): the card
// its tab in front holds, drawn to read (views/pane-card.js), or, for a place
// only one pane can show at a time (Home, Cards, the Shelf, Canvas, a box),
// its name and a word that a click shows it there. A click on a pane puts it
// in focus (controllers/strip.js). A pane is drawn again only when its card
// changes; its scroll stays. Between each two panes, a line to drag
// (.pane-gap, controllers/strip.js) moves the room between them.
import { state } from "../models/state.js";
import { isSettingsPath, paneSpans } from "../models/tabs.js";
import { $ } from "./dom.js";
import { drawPaneCard } from "./pane-card.js";

export const panesEl = $("#panes");
const PLACE = { home: "Home", cards: "Cards", shelf: "Shelf", canvas: "Canvas" };
const drawn = new Map(); // pane id -> what it shows, as last drawn

function placeEl(path) {
	const box = document.createElement("div");
	box.className = "pane__place";
	const name = document.createElement("p");
	name.className = "pane__place-name";
	name.textContent = PLACE[path] || (isSettingsPath(path) ? "Settings" : "") || (path.startsWith("shelf/") ? "A box" : path.startsWith("canvas/") ? "A canvas" : "This card isn't here anymore");
	const hint = document.createElement("p");
	hint.className = "pane__place-hint";
	hint.textContent = "Click to show it here";
	box.append(name, hint);
	return box;
}

/** Draws the panes that aren't in focus (nothing changes for one that shows the same as before). */
export function drawPanes(tabs) {
	const keep = new Set();
	const spans = paneSpans(tabs);
	drawGaps(spans);
	tabs.panes.forEach((p, i) => {
		if (p.id === tabs.focus) return;
		keep.add(p.id);
		const tab = p.list.find((t) => t.id === p.active) || p.list[0];
		const note = tab.path.startsWith("note/") ? state.notes.find((n) => n.id === tab.path.slice(5)) : null;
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
		el.setAttribute("aria-label", note ? `Pane: ${note.title || "a card"}. Click to work in it` : "Pane. Click to work in it");
		const sig = note ? `${note.id}@${note.updatedAt}` : `place:${tab.path}`;
		if (drawn.get(p.id) === sig) return;
		drawn.set(p.id, sig);
		if (note) {
			const card = document.createElement("article");
			card.className = "pane-card";
			drawPaneCard(card, note);
			el.replaceChildren(card);
		} else el.replaceChildren(placeEl(tab.path));
	});
	for (const el of [...panesEl.querySelectorAll(".pane")]) {
		if (keep.has(el.dataset.paneId)) continue;
		drawn.delete(el.dataset.paneId);
		el.remove();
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
		gap.style.setProperty("--gap-x", String(spans[i].x));
		gap.setAttribute("aria-valuenow", String(Math.round(spans[i].x * 100)));
	}
	for (const extra of gaps.slice(Math.max(0, spans.length - 1))) extra.remove();
}
