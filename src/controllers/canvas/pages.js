// The canvas's pages: their numbers, going to one, adding, renaming, deleting.
import { newPage } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { ICONS } from "../../views/canvas/icons.js";
import { esc } from "../../views/canvas/render.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { forgetHistory, forgetRect, hooks, recenter, saveLast, saveNow, touchAll } from "./core.js";
import { commitEdit, isEditing } from "./pointer.js";
import { closeNote } from "./comments.js";
import { askText } from "./panels.js";

export function paintPages() {
	const pages = cv.doc.pages;
	// The pages are tabs; New page sits beside them, outside the tab list (a list of tabs holds only tabs).
	$("#cv-pages").innerHTML =
		`<div class="cv-pages__tabs" role="tablist" aria-label="Canvas pages">` +
		pages.map((p, i) => `<button type="button" class="cv-page${i === cv.page ? " is-on" : ""}" role="tab" aria-selected="${i === cv.page}" data-page="${i}" title="${esc(p.name)} (double-tap to rename)">${i + 1}</button>`).join("") +
		`</div>` +
		`<button type="button" class="cv-page cv-page--add" data-page-add title="New page" aria-label="New page">${ICONS.zoomIn}</button>`;
}

function goPage(i) {
	if (i === cv.page || i < 0 || i >= cv.doc.pages.length) return;
	if (isEditing()) commitEdit();
	closeNote();
	cv.page = i;
	cv.selected.clear();
	forgetRect();
	touchAll();
	recenter({ animate: false });
	paintPages();
	saveLast();
	hooks.code();
}

export function addPage() {
	const page = newPage(cv.doc.pages.length + 1);
	cv.doc.pages.push(page);
	pageChanged();
	goPage(cv.doc.pages.length - 1);
	toast(`Page ${cv.doc.pages.length}: a clean page`);
}

// Pages aren't in undo (it's per page): a change to the list saves right away.
function pageChanged() {
	cv.unsaved = true;
	cv.doc.updatedAt = new Date().toISOString();
	saveNow();
	paintPages();
	hooks.code();
}

export function renamePage(i = cv.page) {
	const page = cv.doc.pages[i];
	askText({
		title: "Rename page",
		value: page.name,
		action: "Rename",
		onDone: (v) => {
			page.name = v;
			pageChanged();
		},
	});
}

export function deletePage(i = cv.page) {
	const page = cv.doc.pages[i];
	const go1 = () => {
		if (cv.doc.pages.length === 1) {
			page.elements = [];
			forgetHistory();
		} else {
			cv.doc.pages.splice(i, 1);
			if (cv.page >= cv.doc.pages.length) cv.page = cv.doc.pages.length - 1;
		}
		cv.selected.clear();
		touchAll();
		pageChanged();
		toast("Page deleted");
	};
	if (!page.elements.length) return go1();
	// Typing the words first keeps a page from going by a slip of the finger (as deleting a box asks for its name).
	const PHRASE = "Delete this page";
	const wrap = document.createElement("div");
	wrap.className = "ask-name";
	const input = document.createElement("input");
	input.className = "name-input ask-name__input ask-name__input--danger";
	input.type = "text";
	input.placeholder = PHRASE;
	input.autocomplete = "off";
	input.spellcheck = false;
	input.setAttribute("aria-label", `Type ${PHRASE} to delete it`);
	wrap.append(input);
	const matches = () => input.value.trim().replace(/\s+/g, " ").toLowerCase() === PHRASE.toLowerCase();
	const remove = () => {
		if (!matches()) {
			input.focus();
			return;
		}
		hideSheet();
		go1();
	};
	const n = page.elements.length;
	const what = n ? `“${page.name}” and the ${n} element${n === 1 ? "" : "s"} on it go for good.` : `“${page.name}” goes for good.`;
	showSheet({
		tone: "danger",
		title: "Delete Page",
		text: `${cv.doc.pages.length === 1 ? `This is the only page: it's emptied instead. ${n ? `The ${n} element${n === 1 ? "" : "s"} on it go for good.` : ""}` : what} Type “${PHRASE}” to delete it.`,
		content: wrap,
		actions: [
			{ label: "Delete page", style: "ghost", close: false, onClick: remove },
			{ label: "Cancel", style: "white" },
		],
	});
	const btn = wrap.parentElement.querySelector(".sheet__actions .btn");
	btn.disabled = true;
	input.addEventListener("input", () => (btn.disabled = !matches()));
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			remove();
		}
	});
	setTimeout(() => input.focus(), 350);
}

/** Hears the page numbers. `openMenu` opens the canvas menu, for a right-click on one. */
export function initPages({ openMenu }) {
	let lastPageTap = { i: -1, at: 0 };
	$("#cv-pages").addEventListener("click", (e) => {
		if (e.target.closest("[data-page-add]")) return addPage();
		const b = e.target.closest("[data-page]");
		if (!b) return;
		const i = Number(b.dataset.page);
		const now = performance.now();
		if (lastPageTap.i === i && now - lastPageTap.at < 400) renamePage(i);
		lastPageTap = { i, at: now };
		goPage(i);
	});
	$("#cv-pages").addEventListener("contextmenu", (e) => {
		const b = e.target.closest("[data-page]");
		if (!b) return;
		e.preventDefault();
		goPage(Number(b.dataset.page));
		openMenu();
	});
}
