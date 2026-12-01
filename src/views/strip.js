// The tabs across the top on a computer (index.html #strip; the rules are
// models/tabs.js, the taps controllers/strip.js). Each tab shows its place's
// icon and name. Drawn only when a tab, or a name it shows, has changed, so
// the many redraws of the cards never touch it.
import { findBox } from "../models/shelf.js";
import { shortName } from "../models/on-this-day.js";
import { state } from "../models/state.js";
import { $ } from "./dom.js";

export const strip = $("#strip");

const PLACES = { home: ["house", "Home"], cards: ["playing-cards-fan", "Cards"], shelf: ["archive", "Shelf"], canvas: ["grip", "Canvas"] };

/** A tab's icon and name, from its route. */
export function placeOf(path) {
	if (PLACES[path]) return PLACES[path];
	const [kind, id] = [path.slice(0, path.indexOf("/")), path.slice(path.indexOf("/") + 1)];
	if (kind === "shelf") return ["archive", findBox(id)?.name || "A box"];
	const note = state.notes.find((n) => n.id === id);
	if (kind === "canvas") return ["grip", note ? shortName(note) : "Canvas"];
	return ["book-open", note ? shortName(note) : "A card"];
}

const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;

let last = null;
let drawnSig = "";

/** Draws the tabs (or leaves them, when nothing they show has changed). `tabs` may be left out to redraw the last ones. */
export function drawStrip(tabs = last) {
	if (!tabs) return;
	last = tabs;
	const places = tabs.list.map((t) => placeOf(t.path));
	const sig = `${tabs.active}|${tabs.list.map((t, i) => `${t.id}:${places[i].join(":")}`).join("|")}`;
	if (sig === drawnSig) return;
	drawnSig = sig;
	const row = document.createElement("div");
	row.className = "strip__tabs";
	tabs.list.forEach((t, i) => {
		// A tab is two buttons side by side: its name (which brings it to the
		// front) and its ×. The one in front is the page you're on.
		const tab = document.createElement("div");
		tab.className = "strip__tab";
		tab.dataset.tabId = t.id;
		tab.draggable = true;
		const on = t.id === tabs.active;
		tab.classList.toggle("strip__tab--on", on);
		const [ic, name] = places[i];
		tab.title = name;
		tab.innerHTML = `<button class="strip__pick" type="button">${icon(ic)}<span class="strip__name"></span></button><button class="strip__close" type="button" data-tab-close>${icon("x")}</button>`;
		const pick = tab.firstElementChild;
		if (on) pick.setAttribute("aria-current", "page");
		pick.lastElementChild.textContent = name;
		tab.querySelector(".strip__close").setAttribute("aria-label", `Close ${name}`);
		row.append(tab);
	});
	const add = document.createElement("button");
	add.type = "button";
	add.className = "strip__btn";
	add.dataset.tabNew = "";
	add.setAttribute("aria-label", "New tab");
	add.title = "New tab";
	add.innerHTML = icon("plus");
	// The panel's button, there only while the panel is folded away (styles/home/side.css).
	const open = document.createElement("button");
	open.type = "button";
	open.className = "strip__btn";
	open.dataset.sideOpen = "";
	open.setAttribute("aria-label", "Show the menu");
	open.title = "Show the menu";
	open.innerHTML = icon("panel-left");
	strip.replaceChildren(open, row, add);
}
