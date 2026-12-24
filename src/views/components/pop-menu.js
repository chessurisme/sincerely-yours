// A small menu that opens at a spot (a right-click) or under a button (a
// "…"): short rows, a key letter at the right of each, lines between groups,
// and a ▸ row that opens a second menu beside it. Used for a card in the side
// panel and for a tab (controllers/card-menu.js, controllers/strip.js). On a
// phone the same rows open as a sheet from the bottom (views/components/menu-sheet.js).
//
// Keys: the arrows move (→ opens a second menu, ← closes it), Enter or Space
// chooses, a row's letter chooses it at once (one inside a ▸ row too, without
// opening it), Escape or Tab closes.

import { phone } from "../media-queries.js";

let open = null;

/**
 * items: [{ id, label, key?, icon?, value?, checked?, danger?, disabled?, title?, sub?: items } | { head } | "-"]
 * checked: true or false makes it a choice among others (a tick at the end of the one chosen).
 * icon: a sprite name (#i-…) shown before the label; head: a quiet line of words, not a row.
 * quick, spread, svg, search: for the phone's sheet only (models/menu-sheet.js, menu-sheet.js).
 * at: { x, y } (a right-click) or anchor: the button it opens from.
 * onPick(id): what was chosen. onClose(): it closed, chosen or not.
 */
export function openPopMenu(menu) {
	return phone.matches ? openSheet(menu) : openSmall(menu);
}

/** The phone's sheet, loaded the first time; the small menu stands in if it can't load. */
function openSheet(menu) {
	closePopMenu();
	const returnFocus = document.activeElement;
	let takeAway = null;
	const close = (back = true) => {
		if (open?.close !== close) return;
		open = null;
		phone.removeEventListener("change", gone);
		window.removeEventListener("hashchange", gone);
		takeAway?.();
		if (back && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
		menu.onClose?.();
	};
	// No longer a phone's screen, or the page behind it changed.
	const gone = () => close(false);
	open = { close };
	phone.addEventListener("change", gone);
	window.addEventListener("hashchange", gone);
	import("./menu-sheet.js").then(
		({ openMenuSheet }) => {
			if (open?.close !== close) return;
			takeAway = openMenuSheet({
				items: menu.items,
				label: menu.label || "Menu",
				onDismiss: () => close(),
				onPick: (id) => {
					close();
					menu.onPick?.(id);
				},
			});
		},
		() => {
			if (open?.close !== close) return;
			phone.removeEventListener("change", gone);
			window.removeEventListener("hashchange", gone);
			open = null;
			openSmall(menu);
		},
	);
	return close;
}

function openSmall({ items, at = null, anchor = null, label = "Menu", onPick, onClose }) {
	closePopMenu();
	const returnFocus = document.activeElement;
	const root = build(items, label);
	document.body.append(root);
	place(root, at || anchorPoint(anchor), !!anchor);
	let sub = null;

	const close = (back = true) => {
		if (open?.root !== root) return;
		open = null;
		sub?.remove();
		root.remove();
		document.removeEventListener("pointerdown", outside, true);
		window.removeEventListener("blur", blurred);
		window.removeEventListener("resize", blurred);
		if (back && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
		onClose?.();
	};
	const pick = (btn) => {
		if (!btn || btn.disabled) return;
		if (btn.dataset.sub) return openSub(btn, true);
		close();
		onPick?.(btn.dataset.id);
	};
	const openSub = (btn, focus) => {
		if (sub?.dataset.of === btn.dataset.id) {
			if (focus) rows(sub)[0]?.focus();
			return;
		}
		sub?.remove();
		const item = items.find((i) => i !== "-" && !i.head && i.id === btn.dataset.id);
		sub = build(item.sub, item.label);
		sub.classList.add("pop--sub");
		sub.dataset.of = item.id;
		document.body.append(sub);
		const r = btn.getBoundingClientRect();
		place(sub, { x: r.right - 4, y: r.top - 5, flipX: r.left + 4 }, false);
		btn.setAttribute("aria-expanded", "true");
		sub.addEventListener("click", (e) => pick(e.target.closest(".pop__item")));
		sub.addEventListener("keydown", keys);
		if (focus) rows(sub)[0]?.focus();
	};
	const closeSub = (focusBack) => {
		if (!sub) return;
		const owner = root.querySelector(`[data-id="${CSS.escape(sub.dataset.of)}"]`);
		owner?.setAttribute("aria-expanded", "false");
		sub.remove();
		sub = null;
		if (focusBack) owner?.focus();
	};
	function keys(e) {
		const menu = e.currentTarget;
		const list = rows(menu);
		const at = list.indexOf(document.activeElement);
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			list[(at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
		} else if (e.key === "ArrowRight" && document.activeElement?.dataset.sub) {
			e.preventDefault();
			openSub(document.activeElement, true);
		} else if (e.key === "ArrowLeft" && menu === sub) {
			e.preventDefault();
			closeSub(true);
		} else if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			pick(document.activeElement.closest(".pop__item"));
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (menu === sub) closeSub(true);
			else close();
		} else if (e.key === "Tab") close(false);
		else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
			const hit = list.find((b) => b.dataset.key === e.key.toLowerCase());
			if (hit) {
				e.preventDefault();
				pick(hit);
				return;
			}
			const inside = menu === root && items.flatMap((i) => i.sub || []).find((i) => i.key?.toLowerCase() === e.key.toLowerCase() && !i.disabled);
			if (inside) {
				e.preventDefault();
				close();
				onPick?.(inside.id);
			}
		}
	}
	const outside = (e) => {
		if (!root.contains(e.target) && !sub?.contains(e.target)) close(false);
	};
	const blurred = () => close(false);

	root.addEventListener("click", (e) => pick(e.target.closest(".pop__item")));
	root.addEventListener("keydown", keys);
	// Pointing at a ▸ row opens its menu; pointing at another row closes it.
	root.addEventListener("pointerover", (e) => {
		const btn = e.target.closest(".pop__item");
		if (!btn || e.pointerType === "touch") return;
		if (btn.dataset.sub) openSub(btn, false);
		else closeSub(false);
	});
	document.addEventListener("pointerdown", outside, true);
	window.addEventListener("blur", blurred);
	window.addEventListener("resize", blurred);
	open = { root, close };
	(rows(root)[0] || root).focus({ preventScroll: true });
	return close;
}

/** Closes the menu that's open, if one is. */
export function closePopMenu() {
	open?.close(false);
}

const rows = (menu) => [...menu.querySelectorAll(".pop__item:not([disabled])")];

function anchorPoint(anchor) {
	const r = anchor.getBoundingClientRect();
	return { x: r.right, y: r.bottom + 4, alignRight: true, above: r.top - 4 };
}

function build(items, label) {
	const menu = document.createElement("div");
	menu.className = "pop";
	menu.setAttribute("role", "menu");
	menu.setAttribute("aria-label", label);
	menu.tabIndex = -1;
	for (const item of items) {
		if (item === "-") {
			const sep = document.createElement("div");
			sep.className = "pop__sep";
			sep.setAttribute("role", "separator");
			menu.append(sep);
			continue;
		}
		if (item.head) {
			const head = document.createElement("div");
			head.className = "pop__head";
			head.textContent = item.head;
			menu.append(head);
			continue;
		}
		const b = document.createElement("button");
		b.type = "button";
		b.className = `pop__item${item.danger ? " pop__item--danger" : ""}${item.className ? ` ${item.className}` : ""}`;
		b.setAttribute("role", "menuitem");
		b.tabIndex = -1;
		b.dataset.id = item.id;
		if (item.disabled) b.disabled = true;
		if (item.title) b.title = item.title;
		if (item.icon) b.insertAdjacentHTML("beforeend", `<svg class="icon icon--16 pop__icon" aria-hidden="true"><use href="#i-${item.icon}" /></svg>`);
		const name = document.createElement("span");
		name.className = "pop__label";
		name.textContent = item.label;
		b.append(name);
		const end = document.createElement("span");
		end.className = "pop__key";
		end.setAttribute("aria-hidden", "true");
		if (item.sub) {
			b.dataset.sub = "1";
			b.setAttribute("aria-haspopup", "menu");
			b.setAttribute("aria-expanded", "false");
			end.innerHTML = '<svg class="icon icon--16"><use href="#i-chevron-right" /></svg>';
		} else if (item.checked !== undefined) {
			b.setAttribute("role", "menuitemradio");
			b.setAttribute("aria-checked", String(!!item.checked));
			if (item.checked) end.innerHTML = '<svg class="icon icon--16"><use href="#i-check" /></svg>';
		} else if (item.key) {
			b.dataset.key = item.key.toLowerCase();
			b.setAttribute("aria-keyshortcuts", item.key.toUpperCase());
			end.textContent = item.key.toUpperCase();
		}
		if (item.value) {
			const v = document.createElement("span");
			v.className = "pop__value";
			v.textContent = item.value;
			b.append(v);
		}
		b.append(end);
		menu.append(b);
	}
	return menu;
}

/** Keeps the menu on screen: it opens down and right of the spot, and flips when there's no room. */
function place(menu, { x, y, alignRight = false, above = null, flipX = null }) {
	const w = menu.offsetWidth;
	const h = menu.offsetHeight;
	const pad = 8;
	let left = alignRight ? x - w : x;
	if (left + w > innerWidth - pad) left = flipX !== null ? flipX - w : innerWidth - pad - w;
	let top = y;
	if (top + h > innerHeight - pad) top = above !== null && above - h >= pad ? above - h : innerHeight - pad - h;
	menu.style.left = `${Math.max(pad, left)}px`;
	menu.style.top = `${Math.max(pad, top)}px`;
}
