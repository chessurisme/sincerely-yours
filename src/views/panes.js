// The panes out of focus, each in its column (index.html #panes): the card
// its tab in front holds, drawn to read (views/pane-card.js), or, for a place
// only one pane can show at a time (Home, Cards, the Shelf, Canvas, a box),
// its name and a word that a click shows it there. A click on a pane puts it
// in focus (controllers/strip.js). A pane is drawn again only when its card
// changes; its scroll stays.
import { state } from "../models/state.js";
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
	name.textContent = PLACE[path] || (path.startsWith("shelf/") ? "A box" : path.startsWith("canvas/") ? "A canvas" : "This card isn't here anymore");
	const hint = document.createElement("p");
	hint.className = "pane__place-hint";
	hint.textContent = "Click to show it here";
	box.append(name, hint);
	return box;
}

/** Draws the panes that aren't in focus (nothing changes for one that shows the same as before). */
export function drawPanes(tabs) {
	const keep = new Set();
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
		el.style.setProperty("--pane-at", String(i));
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
	for (const el of [...panesEl.children]) {
		if (keep.has(el.dataset.paneId)) continue;
		drawn.delete(el.dataset.paneId);
		el.remove();
	}
}
