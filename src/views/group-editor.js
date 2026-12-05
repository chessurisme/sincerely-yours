// The panel on a tab group's chip, like Edge's: a box for its name, a row of
// colored dots, then New tab in group, Fold, Ungroup, Move to a new pane and
// Close group. The name and color change as they are typed or picked
// (controllers/strip.js keeps them). Opens on a right-click, or the menu key,
// on the chip; Escape, Enter in the name, or a press outside closes it.
import { closePopMenu } from "./components/pop-menu.js";

let open = null;

const COLOR_NAME = (c) => c[0].toUpperCase() + c.slice(1);
const icon = (name) => `<svg class="icon icon--16 pop__icon" aria-hidden="true"><use href="#i-${name}" /></svg>`;

/**
 * at: { x, y }. group: { name, color, collapsed }. colors: the names to offer.
 * rows: [{ id, label, icon, disabled?, danger? } | "-"].
 * onName(name), onColor(color): as they change. onPick(id): a row was chosen
 * (the panel closes first). onClose(): it closed.
 */
export function openGroupEditor({ at, group, colors, rows, onName, onColor, onPick, onClose }) {
	closeGroupEditor();
	closePopMenu();
	const root = document.createElement("div");
	root.className = "pop group-pop";
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-label", "Tab group");

	const label = document.createElement("label");
	label.className = "sr-only";
	label.htmlFor = "group-pop-name";
	label.textContent = "Group name";
	const input = document.createElement("input");
	input.id = "group-pop-name";
	input.className = "group-pop__name";
	input.type = "text";
	input.maxLength = 40;
	input.autocomplete = "off";
	input.spellcheck = false;
	input.placeholder = "Name this group";
	input.value = group.name || "";

	const dots = document.createElement("div");
	dots.className = "group-pop__colors";
	dots.setAttribute("role", "radiogroup");
	dots.setAttribute("aria-label", "Color");
	for (const c of colors) {
		const dot = document.createElement("button");
		dot.type = "button";
		dot.className = "group-pop__dot";
		dot.dataset.color = c;
		dot.setAttribute("role", "radio");
		dot.setAttribute("aria-label", COLOR_NAME(c));
		dot.title = COLOR_NAME(c);
		dot.setAttribute("aria-checked", String(c === group.color));
		dot.tabIndex = c === group.color ? 0 : -1;
		dots.append(dot);
	}
	root.append(label, input, dots);

	for (const row of rows) {
		if (row === "-") {
			const sep = document.createElement("div");
			sep.className = "pop__sep";
			sep.setAttribute("role", "separator");
			root.append(sep);
			continue;
		}
		const b = document.createElement("button");
		b.type = "button";
		b.className = `pop__item${row.danger ? " pop__item--danger" : ""}`;
		b.dataset.id = row.id;
		b.disabled = !!row.disabled;
		if (row.title) b.title = row.title;
		b.innerHTML = `${icon(row.icon)}<span class="pop__label"></span>`;
		b.querySelector(".pop__label").textContent = row.label;
		root.append(b);
	}

	document.body.append(root);
	place(root, at);

	const close = () => {
		if (open?.root !== root) return;
		open = null;
		root.remove();
		document.removeEventListener("pointerdown", outside, true);
		window.removeEventListener("blur", blurred);
		window.removeEventListener("resize", blurred);
		onClose?.();
	};
	const pickColor = (dot) => {
		for (const d of dots.children) {
			const on = d === dot;
			d.setAttribute("aria-checked", String(on));
			d.tabIndex = on ? 0 : -1;
		}
		onColor?.(dot.dataset.color);
	};
	const outside = (e) => {
		if (!root.contains(e.target)) close();
	};
	const blurred = () => close();

	input.addEventListener("input", () => onName?.(input.value.trim()));
	dots.addEventListener("click", (e) => {
		const dot = e.target.closest(".group-pop__dot");
		if (dot) pickColor(dot);
	});
	root.addEventListener("click", (e) => {
		const b = e.target.closest(".pop__item");
		if (!b || b.disabled) return;
		close();
		onPick?.(b.dataset.id);
	});
	root.addEventListener("keydown", (e) => {
		if (e.key === "Escape" || (e.key === "Enter" && e.target === input)) {
			e.preventDefault();
			e.stopPropagation();
			return close();
		}
		const dot = e.target.closest(".group-pop__dot");
		if (dot && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
			e.preventDefault();
			const list = [...dots.children];
			const next = list[(list.indexOf(dot) + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length];
			next.focus();
			pickColor(next);
			return;
		}
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			if (e.target === input && e.key === "ArrowUp") return;
			e.preventDefault();
			const stops = [input, dots.querySelector('[aria-checked="true"]') || dots.firstElementChild, ...root.querySelectorAll(".pop__item:not([disabled])")];
			const at = stops.indexOf(dot ? stops[1] : e.target);
			stops[Math.max(0, Math.min(stops.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
		}
	});
	document.addEventListener("pointerdown", outside, true);
	window.addEventListener("blur", blurred);
	window.addEventListener("resize", blurred);
	open = { root, close };
	input.focus({ preventScroll: true });
	input.select();
	return close;
}

/** Closes the panel, if it is open. */
export function closeGroupEditor() {
	open?.close();
}

/** Opens down and right of the spot, kept on screen. */
function place(el, { x, y }) {
	const pad = 8;
	const w = el.offsetWidth;
	const h = el.offsetHeight;
	el.style.left = `${Math.max(pad, Math.min(x, innerWidth - pad - w))}px`;
	el.style.top = `${Math.max(pad, Math.min(y, innerHeight - pad - h))}px`;
}
