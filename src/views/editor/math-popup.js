// The equation pop-up: a centered window to write math in. The result is
// drawn as you type, the way it will sit in the note (Professional: large, on
// a line of its own; Linear: small, among the words), under it the LaTeX, and below that the parts to build it from:
// Structures (fractions, scripts, radicals, integrals, large operators,
// brackets, functions, accents, limits and logs, operators, matrices) and
// Symbols (config/equation-palette.js). A button puts its part in at the
// cursor, around any selected words; Tab jumps to the next empty {}.
// Loaded the first time math is edited (views/editor/math.js).
import "../../styles/editor/popups.css";
import { STRUCTURE_GROUPS, SYMBOL_GROUPS, symbolTex } from "../../config/equation-palette.js";
import { loadMath, mathReady, oneLine, texToHTML } from "../../utils/tex.js";

let root = null;
let current = null; // the open pop-up's state

const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};

/** What a structure's button shows: its LaTeX with the cursor and the empty parts drawn as small boxes. */
const faceOf = (item) => item.face || item.tex.replace("‸", "\\square ").replace(/\{\}/g, "{\\square}");

function build() {
	const dialog = el("div", "popup math-popup");
	dialog.hidden = true;
	dialog.innerHTML = `
		<div class="popup__backdrop" data-popup-close></div>
		<div class="popup__box" role="dialog" aria-modal="true" aria-labelledby="math-popup-title">
			<header class="popup__head">
				<h2 class="popup__title" id="math-popup-title">Equation</h2>
				<div class="popup__seg" role="group" aria-label="How the math is set">
					<button type="button" class="popup__seg-btn" data-mode="professional" aria-pressed="true" >Professional</button>
					<button type="button" class="popup__seg-btn" data-mode="linear" aria-pressed="false" >Linear</button>
				</div>
				<button type="button" class="popup__x" data-popup-close aria-label="Close">
					<svg class="icon icon--16" aria-hidden="true"><use href="#i-x" /></svg>
				</button>
			</header>
			<p class="math-popup__how"></p>
			<div class="math-popup__preview" aria-live="polite"></div>
			<label class="sr-only" for="math-popup-tex">LaTeX</label>
			<textarea class="math-popup__tex" id="math-popup-tex" rows="2" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="LaTeX, like \\frac{a}{b}"></textarea>
			<div class="math-popup__tabs" role="tablist" aria-label="Parts">
				<button type="button" role="tab" class="popup__tab" data-tab="structures" aria-selected="true">Structures</button>
				<button type="button" role="tab" class="popup__tab" data-tab="symbols" aria-selected="false">Symbols</button>
			</div>
			<div class="math-popup__bar">
				<button type="button" class="math-popup__more math-popup__more--prev" data-scroll="-1" aria-label="Show earlier kinds" tabindex="-1" hidden>
					<svg class="icon icon--16" aria-hidden="true"><use href="#i-chevron-left" /></svg>
				</button>
				<div class="math-popup__groups" role="group" aria-label="Kinds"></div>
				<button type="button" class="math-popup__more math-popup__more--next" data-scroll="1" aria-label="Show more kinds" tabindex="-1" hidden>
					<svg class="icon icon--16" aria-hidden="true"><use href="#i-chevron-right" /></svg>
				</button>
			</div>
			<div class="math-popup__grid" role="group" aria-label="Choose one"></div>
			<footer class="popup__foot">
				<span class="popup__keys"><kbd>Tab</kbd> next part · <kbd>Ctrl</kbd> <kbd>Enter</kbd> done</span>
				<button type="button" class="btn btn--outline" data-popup-close>Cancel</button>
				<button type="button" class="btn btn--dark" data-popup-apply>Done</button>
			</footer>
		</div>`;
	document.body.append(dialog);
	return dialog;
}

const q = (s) => root.querySelector(s);

/** Draws the preview from the LaTeX in the box. */
function drawPreview() {
	const tex = q(".math-popup__tex").value.trim();
	const box = q(".math-popup__preview");
	const linear = current.mode === "linear";
	q(".math-popup__how").textContent = !linear ? "Professional: big, on a line of its own."
		: !current.canBlock ? "Linear: small, in line with your words. There is no room for a line of its own here."
		: tex.includes("$") ? "Math with a $ in it needs a line of its own, so it stays there."
		: "Linear: small, in line with your words.";
	box.classList.toggle("math-popup__preview--empty", !tex);
	if (!tex) {
		box.textContent = "Your math shows here";
		return;
	}
	box.innerHTML = texToHTML(linear ? oneLine(tex) : tex, !linear);
	// Linear shows among words, or the two would look alike for short math.
	if (linear) {
		box.prepend(el("span", "math-popup__words", "Your words "));
		box.append(el("span", "math-popup__words", " go on"));
	}
}

/** Marks the way in use. */
function setMode(mode) {
	current.mode = mode;
	for (const b of root.querySelectorAll("[data-mode]")) {
		b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
		b.disabled = b.dataset.mode === "professional" && !current.canBlock;
	}
}

/** Shows a chevron at an end of the row of kinds when there is more beyond it (and takes it away when there is not). */
function syncMore() {
	const row = q(".math-popup__groups");
	const room = row.scrollWidth - row.clientWidth;
	q(".math-popup__more--prev").hidden = row.scrollLeft < 4;
	q(".math-popup__more--next").hidden = room < 4 || row.scrollLeft > room - 4;
}

/** The kinds in the tab in use, and the first one's parts. */
function drawGroups() {
	const groups = current.tab === "structures" ? STRUCTURE_GROUPS : SYMBOL_GROUPS;
	const row = q(".math-popup__groups");
	row.replaceChildren(
		...groups.map((g, i) => {
			const b = el("button", "popup__chip", g.name);
			b.type = "button";
			b.dataset.group = String(i);
			b.setAttribute("aria-pressed", String(i === current.group));
			return b;
		}),
	);
	row.scrollLeft = 0;
	drawGrid();
	requestAnimationFrame(syncMore);
}

/** The parts of the kind in use. */
function drawGrid() {
	const grid = q(".math-popup__grid");
	grid.className = `math-popup__grid math-popup__grid--${current.tab}`;
	grid.replaceChildren();
	if (current.tab === "structures") {
		for (const it of STRUCTURE_GROUPS[current.group].items) {
			const b = el("button", "math-popup__part");
			b.type = "button";
			b.title = it.title;
			b.setAttribute("aria-label", it.title);
			b.dataset.tex = it.tex;
			b.innerHTML = texToHTML(faceOf(it), false);
			grid.append(b);
		}
		return;
	}
	for (const section of SYMBOL_GROUPS[current.group].sections) {
		if (section.title) grid.append(el("p", "math-popup__section", section.title));
		const wrap = el("div", "math-popup__chars");
		for (const c of section.chars) {
			const b = el("button", "math-popup__char", c);
			b.type = "button";
			b.title = c;
			b.setAttribute("aria-label", c);
			b.dataset.tex = symbolTex(SYMBOL_GROUPS[current.group].name, c);
			wrap.append(b);
		}
		grid.append(wrap);
	}
}

/** Puts a part in at the cursor: around the selected words if it has a place for them. */
function insert(tpl) {
	const area = q(".math-popup__tex");
	const { selectionStart: a, selectionEnd: b, value } = area;
	const selected = value.slice(a, b);
	const at = tpl.indexOf("‸");
	let text = tpl.replace("‸", "");
	let caret = a + (at < 0 ? text.length : at);
	if (selected && at >= 0) {
		text = tpl.replace("‸", selected);
		caret = a + at + selected.length;
	}
	area.setRangeText(text, a, b, "end");
	area.setSelectionRange(caret, caret);
	area.focus();
	drawPreview();
}

/** Tab: jumps into the next empty {} (or []) after the cursor, if there is one. */
function nextPart(e) {
	const area = q(".math-popup__tex");
	const from = area.selectionEnd;
	const m = /\{\}|\[\]/.exec(area.value.slice(from));
	if (!m) return false;
	e.preventDefault();
	const at = from + m.index + 1;
	area.setSelectionRange(at, at);
	return true;
}

function close(apply) {
	if (!current) return;
	const state = current;
	current = null;
	const tex = q(".math-popup__tex").value.trim();
	root.hidden = true;
	document.documentElement.classList.remove("popup-open");
	state.back?.focus?.({ preventScroll: true });
	if (apply) state.onApply?.(tex, state.mode === "professional");
	state.onClose?.(apply);
}

/**
 * Opens the pop-up on `tex`. onApply(tex, block) runs on Done, `block` when Professional is picked; onClose(applied) runs
 * whenever it closes (so the editor can take focus back, or drop empty math).
 * `block` opens it set on its own line; `canBlock` false leaves only Linear.
 */
export function openMathPopup({ tex = "", block = false, canBlock = true, onApply, onClose }) {
	if (current) return;
	if (!root) {
		root = build();
		root.addEventListener("click", (e) => {
			if (!current) return;
			if (e.target.closest("[data-popup-close]")) return close(false);
			if (e.target.closest("[data-popup-apply]")) return close(true);
			const more = e.target.closest("[data-scroll]");
			if (more) {
				const row = q(".math-popup__groups");
				row.scrollBy({ left: Number(more.dataset.scroll) * row.clientWidth * 0.7, behavior: "smooth" });
				return;
			}
			const mode = e.target.closest("[data-mode]");
			if (mode) {
				setMode(mode.dataset.mode);
				return drawPreview();
			}
			const tab = e.target.closest("[data-tab]");
			if (tab) {
				current.tab = tab.dataset.tab;
				current.group = 0;
				for (const b of root.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b === tab));
				return drawGroups();
			}
			const chip = e.target.closest("[data-group]");
			if (chip) {
				current.group = Number(chip.dataset.group);
				for (const b of root.querySelectorAll("[data-group]")) b.setAttribute("aria-pressed", String(b === chip));
				chip.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
				return drawGrid();
			}
			const part = e.target.closest("[data-tex]");
			if (part) insert(part.dataset.tex);
		});
		// A button never takes the focus from the box, so the cursor stays where it was.
		root.addEventListener("mousedown", (e) => {
			if (e.target.closest(".math-popup__part, .math-popup__char")) e.preventDefault();
		});
		q(".math-popup__tex").addEventListener("input", drawPreview);
		q(".math-popup__groups").addEventListener("scroll", syncMore, { passive: true });
		window.addEventListener("resize", () => current && syncMore());
		root.addEventListener("keydown", (e) => {
			if (!current) return;
			// Keys typed here are for the pop-up alone: the app's own shortcuts (save, search…) stay out.
			e.stopPropagation();
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				close(false);
			} else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				close(true);
			} else if (e.key === "Tab" && !e.shiftKey && e.target === q(".math-popup__tex")) nextPart(e);
		});
	}
	current = { onApply, onClose, canBlock, tab: "structures", group: 0, back: document.activeElement };
	q(".math-popup__tex").value = tex;
	setMode(block ? "professional" : "linear");
	for (const b of root.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === current.tab));
	root.hidden = false;
	document.documentElement.classList.add("popup-open");
	drawGroups();
	drawPreview();
	const area = q(".math-popup__tex");
	area.focus({ preventScroll: true });
	area.setSelectionRange(area.value.length, area.value.length);
	// Drawn again once KaTeX is in (the first time it is slow to arrive).
	if (!mathReady()) {
		const open = current;
		loadMath().then(() => {
			if (current !== open) return;
			drawPreview();
			drawGrid();
		}).catch(() => {});
	}
}
