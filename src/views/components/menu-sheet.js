// A menu on a phone: a sheet that rises from the bottom, with a grab bar, its
// name and an X, a row of icons for what is done most, then the other rows in
// groups. views/components/pop-menu.js opens it in place of the small menu, and
// loads it (with its CSS) the first time. A ▸ row opens in the sheet itself,
// with a way back. Dragging its top up makes it taller; down closes it.
import "../../styles/components/menu-sheet.css";
import { sheetMatches, sheetParts } from "../../models/menu-sheet.js";
import { reduceMotion } from "../media-queries.js";

const sprite = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}" /></svg>`;

function el(tag, cls, text) {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
}

/**
 * Opens the sheet with pop-menu.js's items. An item can also have `svg` (a
 * drawing of its own in place of a sprite's name), `quick` and `spread`
 * (models/menu-sheet.js); a ▸ row's `search` puts a box with those words over a
 * long list. onPick(id): a row was tapped. onDismiss(): it was
 * closed with nothing chosen. Returns a function that takes the sheet away.
 */
export function openMenuSheet({ items, label, onPick, onDismiss }) {
	const back = el("div", "msheet-back");
	const root = el("div", "msheet");
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-modal", "true");
	root.setAttribute("aria-label", label);
	root.tabIndex = -1;
	const top = el("div", "msheet__top");
	const body = el("div", "msheet__body");
	root.append(top, body);
	document.body.append(back, root);

	const draw = (list, title, from = null, search = "") => {
		drawTop(top, title, !!from);
		body.replaceChildren(...(search ? searched(list, title, search) : rowsOf(list, title)));
		body.scrollTop = 0;
	};
	draw(items, label);
	root.focus({ preventScroll: true });

	root.addEventListener("click", (e) => {
		if (e.target.closest("[data-sheet-close]")) return onDismiss();
		if (e.target.closest("[data-sheet-back]")) {
			draw(items, label);
			root.focus({ preventScroll: true });
			return;
		}
		const b = e.target.closest("[data-id]");
		if (!b) return;
		const item = find(items, b.dataset.id);
		if (item?.sub) {
			draw(item.sub, item.label, items, item.search);
			root.focus({ preventScroll: true });
		} else onPick(b.dataset.id);
	});
	root.addEventListener("keydown", (e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			onDismiss();
		} else if (e.key === "Tab") {
			// Tab goes round inside the sheet.
			const all = [...root.querySelectorAll("button:not([disabled]), input")];
			const edge = e.shiftKey ? all[0] : all.at(-1);
			if (document.activeElement !== edge && !(e.shiftKey && document.activeElement === root)) return;
			e.preventDefault();
			(e.shiftKey ? all.at(-1) : all[0]).focus();
		}
	});
	// A tap off the sheet only closes it: it doesn't reach what is behind.
	back.addEventListener("click", onDismiss);
	dragTop(top, root, onDismiss);

	return () => {
		back.remove();
		root.inert = true;
		if (reduceMotion.matches) return root.remove();
		root.classList.add("is-closing");
		root.addEventListener("animationend", () => root.remove(), { once: true });
		// An animation that never runs (the page is out of sight) must not leave it there.
		setTimeout(() => root.remove(), 600);
	};
}

/** The item with this id, inside ▸ rows too. */
function find(items, id) {
	for (const i of items) {
		if (i === "-") continue;
		if (i.id === id) return i;
		const inside = i.sub && find(i.sub, id);
		if (inside) return inside;
	}
	return null;
}

function drawTop(top, title, inside) {
	const back = el("button", "msheet__btn");
	back.type = "button";
	back.dataset.sheetBack = "";
	back.setAttribute("aria-label", "Back");
	back.innerHTML = sprite("chevron-left");
	const close = el("button", "msheet__btn msheet__close");
	close.type = "button";
	close.dataset.sheetClose = "";
	close.setAttribute("aria-label", "Close");
	close.innerHTML = sprite("x");
	top.replaceChildren(...(inside ? [back] : []), el("h2", "msheet__title", title), close);
}

/** A long list under a box that narrows it. */
function searched(items, title, words) {
	const input = el("input", "msheet__search");
	input.type = "search";
	input.placeholder = words;
	input.setAttribute("aria-label", words);
	const list = el("div");
	const fill = () => {
		const found = sheetMatches(items, input.value);
		list.replaceChildren(...(found.length ? rowsOf(found, title) : [el("p", "msheet__head", "Nothing by that name.")]));
	};
	input.addEventListener("input", fill);
	fill();
	return [input, list];
}

function rowsOf(items, title) {
	const { quick, rows } = sheetParts(items);
	const out = [];
	if (quick.length) {
		const row = el("div", "msheet__quick");
		row.append(...quick.map((i) => button(i, "msheet__icon", i.quick)));
		out.push(row);
	}
	let group = null;
	for (const item of rows) {
		// The sheet's own name is on top already.
		if (item !== "-" && item.head === title) continue;
		if (item === "-" || !group) {
			group = el("div", "msheet__group");
			out.push(group);
			if (item === "-") continue;
		}
		group.append(item.head ? el("p", "msheet__head", item.head) : button(item, "msheet__row", item.label));
	}
	return out;
}

function button(item, cls, words) {
	const b = el("button", cls + (item.danger ? " msheet--danger" : ""));
	b.type = "button";
	b.dataset.id = item.id;
	b.disabled = !!item.disabled;
	// The icon's short word is part of the whole name, for a screen reader.
	if (words !== item.label) b.setAttribute("aria-label", item.label);
	b.innerHTML = item.svg || (item.icon ? sprite(item.icon) : "");
	b.append(el("span", "msheet__label", words));
	if (cls === "msheet__icon") return b;
	if (item.value) b.append(el("span", "msheet__value", item.value));
	if (item.checked !== undefined) b.setAttribute("aria-pressed", String(!!item.checked));
	if (item.checked || item.sub) b.insertAdjacentHTML("beforeend", sprite(item.sub ? "chevron-right" : "check"));
	return b;
}

/** The top follows the finger: up makes the sheet taller, down closes it. */
function dragTop(top, root, onDismiss) {
	let drag = null;
	top.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || e.target.closest("button")) return;
		drag = { y: e.clientY, h: root.offsetHeight, at: performance.now() };
		top.setPointerCapture(e.pointerId);
		root.classList.add("is-dragging");
	});
	top.addEventListener("pointermove", (e) => {
		if (!drag) return;
		const dy = e.clientY - drag.y;
		root.style.translate = `0 ${Math.max(0, dy)}px`;
		root.style.maxHeight = dy < 0 ? `${drag.h - dy}px` : "";
	});
	const end = (e) => {
		if (!drag) return;
		const dy = e.clientY - drag.y;
		const speed = dy / Math.max(1, performance.now() - drag.at);
		drag = null;
		root.classList.remove("is-dragging");
		root.style.maxHeight = "";
		if (e.type === "pointerup" && (dy > root.offsetHeight / 3 || (dy > 24 && speed > 0.5))) return onDismiss();
		root.style.translate = "";
		if (dy < -24) root.classList.add("msheet--tall");
		else if (dy > 24) root.classList.remove("msheet--tall");
	};
	top.addEventListener("pointerup", end);
	top.addEventListener("pointercancel", end);
}
