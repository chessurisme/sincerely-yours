// The Search pop-up (controllers/palette.js): a centered card over the app with
// the cursor already in its box, a row of kinds to look in, a list below it (the
// recent things, or what the words find) and the keys at the foot. Built once,
// on the first Search tap, with its own CSS.
import "../styles/components/palette.css";

export const KINDS = [
	["all", "All"],
	["cards", "Cards"],
	["shelves", "Shelves"],
	["actions", "Actions"],
];

const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;

let root = null;

/** The pop-up's elements, made the first time. */
export function paletteEl() {
	if (root) return root;
	const el = document.createElement("div");
	el.className = "palette";
	el.hidden = true;
	el.innerHTML = `
		<div class="palette__backdrop" data-palette-close></div>
		<div class="palette__box" role="dialog" aria-modal="true" aria-label="Search">
			<div class="palette__head">
				<input class="palette__input" type="search" placeholder="Search" aria-label="Search" autocomplete="off" spellcheck="false" enterkeyhint="search" />
				<button class="palette__x" type="button" data-palette-close aria-label="Close search">${icon("x")}</button>
			</div>
			<div class="palette__kinds" role="tablist" aria-label="Look in"></div>
			<div class="palette__list" role="listbox" aria-label="Results"></div>
			<div class="palette__keys" aria-hidden="true">
				<span>Close <kbd>Esc</kbd></span>
				<span>Change type <kbd>←</kbd><kbd>→</kbd></span>
				<span>Open <kbd>↵</kbd></span>
				<span class="palette__keys-end">Search in Cards <kbd>Tab</kbd></span>
			</div>
		</div>`;
	const kinds = el.querySelector(".palette__kinds");
	for (const [id, label] of KINDS) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "palette__kind";
		b.role = "tab";
		b.dataset.kind = id;
		b.textContent = label;
		kinds.append(b);
	}
	document.body.append(el);
	root = el;
	return el;
}

/** Marks the kind in use. */
export function showKind(kind) {
	for (const b of root.querySelectorAll(".palette__kind")) {
		const on = b.dataset.kind === kind;
		b.classList.toggle("palette__kind--on", on);
		b.setAttribute("aria-selected", String(on));
	}
}

/**
 * Draws the list: groups of rows, each { id, icon (sprite name) or svg (markup), title, sub, hint }.
 * `at` is the row lit up for Enter.
 */
export function drawList(groups, at) {
	const list = root.querySelector(".palette__list");
	list.replaceChildren();
	let n = 0;
	if (!groups.some((g) => g.rows.length)) {
		const none = document.createElement("p");
		none.className = "palette__none";
		none.textContent = "Nothing found. Press Tab to search in Cards";
		list.append(none);
		return;
	}
	for (const g of groups) {
		if (!g.rows.length) continue;
		const head = document.createElement("p");
		head.className = "palette__group";
		head.textContent = g.title;
		list.append(head);
		for (const r of g.rows) {
			const row = document.createElement("button");
			row.type = "button";
			row.className = "palette__row";
			row.role = "option";
			row.dataset.at = String(n);
			row.classList.toggle("palette__row--on", n === at);
			row.setAttribute("aria-selected", String(n === at));
			const lead = document.createElement("span");
			lead.className = "palette__lead";
			lead.innerHTML = r.svg || icon(r.icon || "search");
			const title = document.createElement("span");
			title.className = "palette__title";
			title.textContent = r.title;
			row.append(lead, title);
			if (r.sub) {
				const sub = document.createElement("span");
				sub.className = "palette__sub";
				sub.textContent = r.sub;
				title.append(sub);
			}
			if (r.hint) {
				const hint = document.createElement("span");
				hint.className = "palette__hint";
				hint.textContent = r.hint;
				row.append(hint);
			}
			list.append(row);
			n++;
		}
	}
}

/** Lights the row at `at` and keeps it in sight. */
export function lightRow(at) {
	let on = null;
	for (const row of root.querySelectorAll(".palette__row")) {
		const is = row.dataset.at === String(at);
		row.classList.toggle("palette__row--on", is);
		row.setAttribute("aria-selected", String(is));
		if (is) on = row;
	}
	on?.scrollIntoView({ block: "nearest" });
}
