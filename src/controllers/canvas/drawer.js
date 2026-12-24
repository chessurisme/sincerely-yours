// The drawer: cards and components to add.
import { cv } from "../../models/canvas-session.js";
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { cardType } from "../../models/note.js";
import { state } from "../../models/state.js";
import { searchNotes } from "../../models/search.js";
import { shortName } from "../../models/on-this-day.js";
import { tileEl } from "../../views/cards/card.js";
import { ICONS } from "../../views/canvas/icons.js";
import { esc, picture } from "../../views/canvas/render.js";
import { $ } from "../../views/dom.js";
import { notesMap } from "./core.js";
import { addComponent, deleteComponent, loadComponents } from "./components.js";
import { closePops, hidePanel } from "./panels.js";
import { addCard } from "./place.js";

let drawerMode = "cards"; // the drawer's list: cards | components
let drawerFaces = null;
let drawerLimit = 80;

export function openDrawer(mode) {
	closePops();
	drawerLimit = 80;
	drawerMode = mode;
	$("#cv-appearance-label").hidden = mode === "components";
	const d = $("#cv-cards");
	d.hidden = false;
	const text = { cards: ["Add cards", "Find a card", "Tap a card to add it, or drag it onto the board."], components: ["Components", "Find a component", "Pick elements and press Ctrl+K (or More › Create component) to make one. Tap to add, or drag onto the board."] }[mode];
	d.setAttribute("aria-label", text[0]);
	$("#cv-cards-search").placeholder = text[1];
	$("#cv-cards-search").value = "";
	d.querySelector(".cv__drawer-hint").textContent = text[2];
	paintDrawer();
	if (matchMedia("(hover: hover)").matches) $("#cv-cards-search").focus();
}

export function closeDrawer() {
	drawerFaces?.disconnect();
	hidePanel($("#cv-cards"));
}

const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);

async function paintDrawer() {
	drawerFaces?.disconnect();
	const list = $("#cv-cards-list");
	const query = $("#cv-cards-search").value;
	const q = words(query);
	if (drawerMode === "cards") {
		const candidates = searchNotes(state.notes, query).filter((n) => n.id !== cv.noteId);
		const found = candidates.slice(0, drawerLimit);
		list.innerHTML = found.length
			? found
					.map((n) => {
						const type = cardType(n) || "note";
						const title = shortName(n) || TYPE_LABEL[type];
						return `<li><button type="button" class="cv-drawer-item" draggable="true" data-card="${esc(n.id)}">${typeIcon(type, "cv-drawer-item__icon")}<span class="cv-drawer-item__title">${esc(title)}</span><span class="cv-drawer-item__type">${esc(TYPE_LABEL[type] || "")}</span></button></li>`;
					})
					.join("")
			: '<li class="cv-drawer-empty">No cards found.</li>';
		if (candidates.length > found.length) list.insertAdjacentHTML("beforeend", `<li><button type="button" class="cv-drawer-item" data-drawer-more>Show more cards (${candidates.length - found.length} remaining)</button></li>`);
		fillDrawerFaces(list);
		return;
	}
	const comps = (await loadComponents()).filter((c) => !q.length || q.every((w) => c.name.toLowerCase().includes(w)));
	list.innerHTML = comps.length
		? comps
				.map((c) => {
					const pic = picture(c.elements, { theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light", byId: new Map(c.elements.map((e) => [e.id, e])), notes: notesMap(), pad: 8, background: false, maxSize: 64 });
					return `<li class="cv-comp"><button type="button" class="cv-drawer-item" draggable="true" data-component="${esc(c.id)}"><span class="cv-comp__pic">${pic ? pic.svg : ""}</span><span class="cv-drawer-item__title">${esc(c.name)}</span><span class="cv-drawer-item__type">${c.elements.length} element${c.elements.length === 1 ? "" : "s"}</span></button><button type="button" class="cv-comp__del" data-component-del="${esc(c.id)}" aria-label="Delete component ${esc(c.name)}" title="Delete component">${ICONS.trash}</button></li>`;
				})
				.join("")
		: '<li class="cv-drawer-empty">No components yet.</li>';
}

function fillDrawerFaces(list) {
	if ($("#cv-appearance").value !== "original") return;
	// A long library should not build every rich face before the drawer opens.
	const pending = new WeakMap();
	drawerFaces = new IntersectionObserver((entries) => {
		for (const e of entries) {
			if (!e.isIntersecting) continue;
			const item = pending.get(e.target);
			e.target.append(tileEl(item));
			drawerFaces.unobserve(e.target);
		}
	}, { root: list, rootMargin: "160px" });
	for (const button of list.querySelectorAll(".cv-drawer-item")) {
		const item = notesMap().get(button.dataset.card);
		if (!item) continue;
		const preview = document.createElement("span");
		preview.className = "cv-picker-face";
		preview.setAttribute("inert", "");
		preview.setAttribute("aria-hidden", "true");
		pending.set(preview, item);
		button.firstElementChild.replaceWith(preview);
		drawerFaces.observe(preview);
	}
}

/** Hears the drawer. */
export function initDrawer() {
	$("#cv-cards-close").addEventListener("click", closeDrawer);
	$("#cv-cards-search").addEventListener("input", () => { drawerLimit = 80; paintDrawer(); });
	$("#cv-appearance").addEventListener("change", paintDrawer);
	$("#cv-cards-search").addEventListener("keydown", (e) => e.key === "Escape" && closeDrawer());
	$("#cv-cards-list").addEventListener("click", (e) => {
		if (e.target.closest("[data-drawer-more]")) {
			const list = $("#cv-cards-list");
			const top = list.scrollTop;
			drawerLimit += 80;
			paintDrawer().then(() => (list.scrollTop = top));
			return;
		}
		const del = e.target.closest("[data-component-del]");
		if (del) return deleteComponent(del.dataset.componentDel, paintDrawer);
		const card = e.target.closest("[data-card]");
		if (card) {
			addCard(card.dataset.card);
			if (matchMedia("(max-width: 640px)").matches) closeDrawer();
			return;
		}
		const comp = e.target.closest("[data-component]");
		if (comp) {
			addComponent(comp.dataset.component);
			if (matchMedia("(max-width: 640px)").matches) closeDrawer();
		}
	});
	$("#cv-cards-list").addEventListener("dragstart", (e) => {
		const card = e.target.closest("[data-card]");
		const comp = e.target.closest("[data-component]");
		if (card) e.dataTransfer.setData("application/x-sy-card", card.dataset.card);
		else if (comp) e.dataTransfer.setData("application/x-sy-component", comp.dataset.component);
		e.dataTransfer.effectAllowed = "copy";
	});
}
