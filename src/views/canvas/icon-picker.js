// The Canvas's icon finder: every Lucide icon (with the lab's beta ones) and
// every brand from Simple Icons, searchable by name (and icons by their tags). One panel; picking calls
// back with what the Canvas keeps: { icon, nodes, filled, title }.
import { noted } from "../../models/problems.js";
import { searchIcons } from "../../models/icon-search.js";
import { iconNodesNow, iconSVGNow, isLabIcon, loadIconSet, loadIconTags } from "../icons/lucide-set.js";
import { loadBrands } from "./brand-icons.js";
import { ICONS } from "./icons.js";
import { esc } from "./render.js";

let panel = null;

function build() {
	const root = document.createElement("div");
	root.className = "cv-finder";
	root.hidden = true;
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-label", "Find an icon");
	root.innerHTML = `
		<div class="cv-finder__grip" title="Drag to move" aria-hidden="true"><span></span></div>
		<div class="cv-finder__head">
			<label class="cv-finder__search">${ICONS.search}<input type="search" placeholder="Find an icon" aria-label="Find an icon" autocomplete="off" enterkeyhint="search" /></label>
			<button type="button" class="cv-finder__close" aria-label="Close">${ICONS.close}</button>
		</div>
		<div class="cv-finder__list">
			<p class="cv-finder__label">Icons <span>Lucide</span></p>
			<div class="cv-finder__grid" data-grid="icons" role="listbox" aria-label="Icons"></div>
			<p class="cv-finder__note" data-note="icons" aria-live="polite"></p>
			<p class="cv-finder__label">Brands <span>Simple Icons</span></p>
			<div class="cv-finder__grid" data-grid="brands" role="listbox" aria-label="Brand icons"></div>
			<p class="cv-finder__note" data-note="brands" aria-live="polite"></p>
		</div>`;
	document.body.append(root);
	const input = root.querySelector("input");
	let timer = 0;
	input.addEventListener("input", () => {
		clearTimeout(timer);
		timer = setTimeout(render, 90);
	});
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") root.querySelector(".cv-finder__cell")?.click();
	});
	root.querySelector(".cv-finder__close").addEventListener("click", close);
	makeDraggable(root);
	root.querySelector(".cv-finder__list").addEventListener("click", (e) => {
		const cell = e.target.closest(".cv-finder__cell");
		if (!cell) return;
		const pick = panel.onPick;
		const value = cell.dataset.value;
		close();
		if (value.startsWith("brand:")) {
			const b = panel.brands.find((x) => `brand:${x.slug}` === value);
			if (b) pick({ icon: value, nodes: [["path", { d: b.path }]], filled: true, title: b.title, hex: b.hex });
		} else {
			const name = value.slice(7);
			pick({ icon: value, nodes: iconNodesNow(name), filled: false, title: name });
		}
	});
	return { root, input, brands: null, onPick: null, current: "" };
}

// Where the panel was dragged to (left, top in px), kept while the app is open; null = the middle.
let spot = null;

/** Keeps the panel inside the window, at `spot` (or the middle). */
function place(root) {
	if (!spot) {
		root.style.left = root.style.top = root.style.translate = "";
		return;
	}
	const { width, height } = root.getBoundingClientRect();
	const x = Math.min(Math.max(8, spot.x), window.innerWidth - width - 8);
	const y = Math.min(Math.max(8, spot.y), window.innerHeight - Math.min(height, 120));
	root.style.left = `${Math.round(x)}px`;
	root.style.top = `${Math.round(y)}px`;
	root.style.translate = "none";
}

/** The grip and the head's empty space move the panel; the search box and buttons stay theirs. */
function makeDraggable(root) {
	root.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || !e.target.closest(".cv-finder__grip, .cv-finder__head") || e.target.closest("input, button, label")) return;
		e.preventDefault();
		const r = root.getBoundingClientRect();
		const dx = e.clientX - r.left;
		const dy = e.clientY - r.top;
		// is-moved stays until it closes: the opening pop never plays again mid-drag.
		root.classList.add("is-dragging", "is-moved");
		root.setPointerCapture(e.pointerId);
		const move = (m) => {
			spot = { x: m.clientX - dx, y: m.clientY - dy };
			place(root);
		};
		const up = () => {
			root.classList.remove("is-dragging");
			root.removeEventListener("pointermove", move);
			root.removeEventListener("pointerup", up);
			root.removeEventListener("pointercancel", up);
		};
		root.addEventListener("pointermove", move);
		root.addEventListener("pointerup", up);
		root.addEventListener("pointercancel", up);
	});
	// Double-tap the grip: back to the middle.
	root.querySelector(".cv-finder__grip").addEventListener("dblclick", () => {
		spot = null;
		place(root);
	});
	window.addEventListener("resize", () => !root.hidden && place(root));
}

const MAX = 300;

// Close words first: names that start with the query, then names that hold it.
function rank(list, q, nameOf) {
	if (!q) return list.slice(0, MAX);
	const words = q.split(/\s+/).filter(Boolean);
	const hits = [];
	for (const item of list) {
		const name = nameOf(item);
		if (!words.every((w) => name.includes(w))) continue;
		hits.push([name.startsWith(words[0]) ? (name === q ? 0 : 1) : 2, name.length, item]);
		if (hits.length > 4000) break;
	}
	return hits
		.sort((a, b) => a[0] - b[0] || a[1] - b[1])
		.slice(0, MAX)
		.map((h) => h[2]);
}

const ICON_MAX = 240;
const BRAND_MAX = 120;

// Both sets at once: the Lucide icons (with the lab's) and the brands, each
// under its own label, so nothing needs switching to find a logo.
async function render() {
	const { root, input } = panel;
	const q = input.value.trim().toLowerCase();
	const iconGrid = root.querySelector('[data-grid="icons"]');
	const brandGrid = root.querySelector('[data-grid="brands"]');
	const iconNote = root.querySelector('[data-note="icons"]');
	const brandNote = root.querySelector('[data-note="brands"]');
	const token = (panel.token = (panel.token || 0) + 1);
	iconNote.textContent = "Loading…";
	if (!panel.brands) brandNote.textContent = "Loading…";
	const icons = Promise.all([loadIconSet(), loadIconTags().catch(noted("The icon search words did not load", { part: "Canvas" }, null))]).then(
		([names, tags]) => {
			if (token !== panel.token) return;
			const list = searchIcons(names, tags, q, ICON_MAX);
			iconGrid.innerHTML = list.map((n) => `<button type="button" class="cv-finder__cell" role="option" data-value="lucide:${esc(n)}" title="${esc(n)}${isLabIcon(n) ? " (lab)" : ""}" aria-label="${esc(n)}" aria-selected="${panel.current === `lucide:${n}`}">${iconSVGNow(n)}</button>`).join("");
			iconNote.textContent = list.length ? (list.length === ICON_MAX ? "Type to find more." : "") : "No icon by that name or tag.";
		},
		() => {
			if (token === panel.token) iconNote.textContent = "The icons couldn't load.";
		},
	);
	const brands = (panel.brands ? Promise.resolve(panel.brands) : loadBrands()).then(
		(all) => {
			panel.brands = all;
			if (token !== panel.token) return;
			const list = rank(all, q, (b) => `${b.title.toLowerCase()} ${b.slug}`).slice(0, BRAND_MAX);
			brandGrid.innerHTML = list.map((b) => `<button type="button" class="cv-finder__cell" role="option" data-value="brand:${esc(b.slug)}" title="${esc(b.title)}" aria-label="${esc(b.title)}" aria-selected="${panel.current === `brand:${b.slug}`}"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="${esc(b.path)}"/></svg></button>`).join("");
			brandNote.textContent = list.length ? (list.length === BRAND_MAX ? "Type to find more." : "") : "No brand by that name.";
		},
		() => {
			if (token === panel.token) brandNote.textContent = navigator.onLine ? "The brand icons couldn't load." : "The brand icons need a connection the first time.";
		},
	);
	await Promise.all([icons, brands]);
}

function outside(e) {
	if (panel && !panel.root.contains(e.target)) close();
}
function keys(e) {
	if (e.key === "Escape") {
		e.stopPropagation();
		close();
	}
}

export function closeIconFinder() {
	close();
}

function close() {
	if (!panel || panel.root.hidden) return;
	panel.root.hidden = true;
	document.removeEventListener("pointerdown", outside, true);
	document.removeEventListener("keydown", keys, true);
}

/** Opens the finder. `current` is the icon in use ("lucide:heart"), shown picked. */
export function openIconFinder({ current = "", onPick }) {
	if (!panel) panel = build();
	panel.onPick = onPick;
	panel.current = current;
	panel.root.classList.remove("is-moved");
	panel.root.hidden = false;
	place(panel.root);
	panel.input.value = "";
	render();
	setTimeout(() => {
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("keydown", keys, true);
		if (matchMedia("(hover: hover)").matches) panel.input.focus();
	}, 0);
}

export const iconFinderOpen = () => !!panel && !panel.root.hidden;
