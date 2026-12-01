import { saveNoteChange } from "../../models/note-commands.js";
// The Canvas tab (#/canvas, or #/canvas/<card id> for a canvas saved as a
// card): its tools, pages, menu, keys, copy and paste, drag and drop, the
// cards and components drawers, the code panel and comments. The board
// itself is in core.js (drawing, undo, saving) and pointer.js (touch).
//
// Keys (not while typing): V select, R rectangle, O ellipse, A arrow, L line,
// D draw, T text, I icon, F frame, C comment, Z snap on or off; Ctrl+Z / Ctrl+Shift+Z
// undo and redo, Ctrl+D duplicate, Ctrl+C / X / V copy, cut and paste, Delete,
// Ctrl+K make a component of what's picked, Ctrl+G group and Ctrl+Shift+G
// ungroup what's picked, Alt+L lock, Alt+P present and Alt+E edit again, Ctrl+A pick all,
// arrows nudge, Ctrl + / − zoom, Shift+1 everything in view.
import { boundsOf, cloneElements, groupInto, withHeld, docCode, docText, elementCode, frameAround, GRID, isLinear, makeElement, newDoc, newId, newPage, normalizeElement, parseCode, snap } from "../../models/canvas.js";
import { cv, currentPage } from "../../models/canvas-session.js";
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { copiedItem, pasteSource } from "../../models/copied.js";
import { db, uid } from "../../models/db.js";
import { cardType, isCanvas } from "../../models/note.js";
import { state } from "../../models/state.js";
import { searchNotes } from "../../models/search.js";
import { boxesMatching } from "../../models/shelf.js";
import { shortName } from "../../models/on-this-day.js";
import { tileEl } from "../../views/cards/card.js";
import { boxFaceEl } from "../../views/shelf.js";
import { dayKey } from "../../utils/dates.js";
import { fileToDataURL } from "../../utils/image-compress.js";
import { CANVAS_IMAGE_CHARS } from "../../config/images.js";
import { loadBrands } from "../../views/canvas/brand-icons.js";
import { closeIconFinder, iconFinderOpen, openIconFinder } from "../../views/canvas/icon-picker.js";
import { ICONS } from "../../views/canvas/icons.js";
import { realHeight } from "../../views/canvas/real.js";
import { esc, lineBox, picture, textBox, textWidth } from "../../views/canvas/render.js";
import { hideSheet, isSheetOpen, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { iconNodesNow, loadIconSet } from "../../views/icons/lucide-set.js";
import { renderThread } from "../../views/thread/thread.js";
import { go } from "../router.js";
import { markDirty } from "../sync.js";
import { boxesMap, pinNum, canRedo, canUndo, change, clearThreadStale, deselect, dom, els, elsById, flushSave, folded, forgetHistory, markVersionBase, forgetRect, hooks, initCore, inChange, lastOpen, loadScratch, notesMap, recenter, redo, saveLast, saveNow, saveScratch, schedule, select, selectedEls, setSaved, svgRect, threadStale, toBoard, toScreen, touchAll, undo, visibleEls, zoomTo } from "./core.js";
import { exportPicture } from "./io.js";
import { commitEdit, initPointer, isEditing, lastStyle, pointerHooks, startEdit, TEXT_KEYS, toggleTextStyle } from "./pointer.js";
import { closePop, deleteSelected, duplicate, groupSelected, initToolbar, openElementMenu, openPlaceMenu, reorder, toggleLock, ungroupSelected } from "./toolbar.js";

const TOOLS = [
	["select", "V", "Selection"],
	["rectangle", "R", "Rectangle"],
	["ellipse", "O", "Ellipse"],
	["arrow", "A", "Arrow"],
	["line", "L", "Line"],
	["draw", "D", "Draw"],
	["text", "T", "Text"],
	["icon", "I", "Icon"],
	["frame", "F", "Frame"],
	["comment", "C", "Comment"],
];
const KEY_TOOL = Object.fromEntries(TOOLS.map(([t, k]) => [k.toLowerCase(), t]));

let active = false;
let loadToken = 0;
let clip = null; // { els, code, pastes, at } what Ctrl+C took
let iconSpot = null; // where a new icon goes
let noteOpen = null; // the comment open: { id, isNew }
let drawerMode = "cards"; // the drawer's list: cards | components
let components = null; // [{ id, name, elements, createdAt }] made with Ctrl+K, synced with the settings
let drawerFaces = null;
let drawerLimit = 80;

const typing = (t) => t instanceof Element && !!t.closest("input, textarea, select, [contenteditable='true'], .ProseMirror");

// ---- Tools and the board's own buttons --------------------------------------------------

function paintTools() {
	$("#cv-tools").innerHTML =
		TOOLS.map(([t, k, label]) => `<button type="button" class="cv-tool" data-tool="${t}" aria-pressed="${cv.tool === t}" title="${label} (${k})" aria-label="${label}" aria-keyshortcuts="${k}">${ICONS[t]}<kbd>${k}</kbd></button>`).join("") +
		`<span class="cv-tools__sep" aria-hidden="true"></span>` +
		`<button type="button" class="cv-tool" data-add="cards" title="Add cards (Alt+C)" aria-label="Add cards" aria-keyshortcuts="Alt+C">${ICONS.card}</button>` +
		`<button type="button" class="cv-tool" data-add="shelves" title="Add shelves (Alt+S)" aria-label="Add shelves" aria-keyshortcuts="Alt+S">${ICONS.shelf}</button>` +
		`<button type="button" class="cv-tool" data-picture title="Add pictures (P)" aria-label="Add pictures" aria-keyshortcuts="P">${ICONS.image}<kbd>P</kbd></button>` +
		`<span class="cv-tools__sep" aria-hidden="true"></span><button type="button" class="cv-tool cv-tool--snap" data-snap aria-pressed="${cv.snap}" title="Snap (Z): to the dots and to other elements" aria-label="Snap" aria-keyshortcuts="Z">${ICONS.snap}<kbd>Z</kbd></button>`;
}

function paintView() {
	$("#cv-view").innerHTML = `<button type="button" class="cv-btn" data-view="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ICONS.undo}</button><button type="button" class="cv-btn" data-view="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${ICONS.redo}</button><span class="cv-view__sep" aria-hidden="true"></span><button type="button" class="cv-btn" data-view="out" title="Zoom out (Ctrl −)" aria-label="Zoom out">${ICONS.zoomOut}</button><button type="button" class="cv-view__zoom" data-view="reset" data-cv-zoom-label title="Zoom to 100%" aria-label="Zoom to 100%">100%</button><button type="button" class="cv-btn" data-view="in" title="Zoom in (Ctrl +)" aria-label="Zoom in">${ICONS.zoomIn}</button><button type="button" class="cv-btn" data-view="recenter" title="Re-center (Shift+1)" aria-label="Re-center">${ICONS.recenter}</button><button type="button" class="cv-btn" data-view="full" title="Fullscreen" aria-label="Fullscreen" aria-pressed="false">${ICONS.fullscreen}</button>`;
}

/** Fullscreen: the Cards / Shelf / Canvas tabs hide, and the browser goes full screen where it can. */
function setFull(on) {
	document.documentElement.classList.toggle("cv-full", on);
	const b = $('[data-view="full"]');
	if (b) {
		b.setAttribute("aria-pressed", String(on));
		b.innerHTML = on ? ICONS.exitFullscreen : ICONS.fullscreen;
		b.title = on ? "Leave fullscreen" : "Fullscreen";
		b.setAttribute("aria-label", b.title);
	}
	const el = document.documentElement;
	if (on && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
	if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
	forgetRect();
	schedule();
}

function paintUndo() {
	const u = $('[data-view="undo"]');
	const r = $('[data-view="redo"]');
	if (u) u.disabled = !canUndo();
	if (r) r.disabled = !canRedo();
}

export function setTool(t) {
	if (isEditing()) commitEdit();
	// The Frame tool with things picked: one frame around them all, at once.
	if (t === "frame" && cv.tool === "select" && frameSelection()) return;
	cv.tool = t;
	if (t !== "draw") cv.pen.mode = "pen";
	dom.root.dataset.inHand = t;
	$("#cv-tools")
		.querySelectorAll("[data-tool]")
		.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t)));
	if (t === "icon") openIcon(null);
	schedule();
}

/** Puts a frame around what's picked (and behind it). True when it did. */
function frameSelection() {
	const sel = selectedEls().filter((e) => e.type !== "frame" || cv.selected.size > 1);
	if (!sel.length || (sel.length === 1 && sel[0].type === "frame")) return false;
	const byId = elsById();
	const box = boundsOf(sel.map((e) => (isLinear(e) ? lineBox(e, byId) : e)));
	if (!box) return false;
	const frame = makeElement("frame", {
		name: `Frame ${els().filter((e) => e.type === "frame").length + 1}`,
		...frameAround(box, cv.snap),
	});
	// Behind the first of them, so it holds them rather than covering them.
	change(() => {
		const list = els();
		const first = Math.min(...sel.map((e) => list.indexOf(e)));
		list.splice(Math.max(0, first), 0, frame);
	});
	select([frame.id]);
	toast(`Framed ${sel.length} element${sel.length === 1 ? "" : "s"}`, 1200);
	return true;
}

function setSnap(on) {
	cv.snap = on;
	$("[data-snap]")?.setAttribute("aria-pressed", String(on));
	db.setSetting("canvasSnap", on);
	toast(on ? "Snap on" : "Snap off", 900);
}

// ---- Pages -----------------------------------------------------------------------------

function paintPages() {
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

function addPage() {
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

function askText({ title, text, value = "", label, action, onDone }) {
	const wrap = document.createElement("div");
	const input = document.createElement("input");
	input.className = "name-input";
	wrap.className = "box-name";
	input.type = "text";
	input.value = value;
	input.maxLength = 120;
	input.setAttribute("aria-label", label || title);
	wrap.append(input);
	const done = () => {
		const v = input.value.trim();
		if (!v) return;
		hideSheet();
		onDone(v);
	};
	showSheet({ title, text, content: wrap, actions: [{ label: action, style: "dark", close: false, onClick: done }, { label: "Cancel", style: "white" }] });
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			done();
		}
	});
	setTimeout(() => {
		input.focus();
		input.select();
	}, 350);
}

function renamePage(i = cv.page) {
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

function deletePage(i = cv.page) {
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
	wrap.className = "box-name";
	const input = document.createElement("input");
	input.className = "name-input box-name__input box-name__input--danger";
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

// ---- The canvas menu ---------------------------------------------------------------------

function menuItems() {
	const card = !!cv.noteId;
	const items = [
		["new", "New canvas", ICONS.newPage],
		card ? ["show-card", "Saved as a card", ICONS.check] : ["save-card", "Save as a card", ICONS.save],
		["-"],
		["add-card", "Add a card…", ICONS.card],
		["components", "Components…", ICONS.component],
		["code", "Code (picture ↔ code)", ICONS.code],
		["present", "Present (Alt+P)", ICONS.fullscreen],
		// Folding, when something on the page has lines leaving it.
		...([...folded().sides.keys()].some((id) => elsById().get(id)?.type !== "frame") ? [["fold-all", "Collapse all", ICONS.fold], ["open-all", "Expand all", ICONS.unfold]] : []),
		["-"],
		["export-png", "Export page as PNG", ICONS.exportPng],
		["export-svg", "Export page as SVG", ICONS.exportSvg],
		["-"],
		["new-page", "New page", ICONS.zoomIn],
		["rename-page", "Rename page", ICONS.text],
		["delete-page", "Delete page", ICONS.trash],
	];
	// A divider is the line between two groups: the item before it keeps none of its own, so there is one line, not two.
	return items
		.map(([id, label, icon], i) =>
			id === "-"
				? '<li role="separator" class="cv-menu__sep"></li>'
				: `<li role="none"><button class="menu__item${id === "delete-page" ? " menu__item--danger" : ""}${items[i + 1]?.[0] === "-" ? " menu__item--group-end" : ""}" type="button" role="menuitem" data-cv-menu="${id}">${esc(label)}${icon}</button></li>`,
		)
		.join("");
}

function toggleMenu(force, { focus = false } = {}) {
	const menu = $("#cv-menu");
	const open = force ?? menu.hidden;
	const btn = $("#cv-menu-btn");
	btn.setAttribute("aria-expanded", String(open));
	if (!open) {
		const hadFocus = menu.contains(document.activeElement);
		menu.hidden = true;
		if (focus || hadFocus) btn.focus({ preventScroll: true });
		return;
	}
	closePops();
	menu.innerHTML = menuItems();
	menu.hidden = false;
	// The first row has the focus, so the arrow keys work at once (a mouse click on the button shows no ring).
	menu.querySelector(".menu__item")?.focus({ preventScroll: true });
}

/** The menu's keys: arrows and Home/End move along its rows, Escape or Tab closes it. */
function onMenuKey(e) {
	const rows = [...$("#cv-menu").querySelectorAll(".menu__item")];
	const at = rows.indexOf(document.activeElement);
	if (e.key === "ArrowDown" || e.key === "ArrowUp") {
		e.preventDefault();
		rows[(at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
	} else if (e.key === "Home" || e.key === "End") {
		e.preventDefault();
		rows[e.key === "Home" ? 0 : rows.length - 1]?.focus();
	} else if (e.key === "Escape") {
		e.preventDefault();
		e.stopPropagation();
		toggleMenu(false, { focus: true });
	} else if (e.key === "Tab") toggleMenu(false, { focus: true });
}

async function onMenu(id) {
	toggleMenu(false);
	switch (id) {
		case "new":
			return newCanvas();
		case "save-card":
			return saveAsCard();
		case "show-card":
			return toast("This canvas is a card: it saves itself, and is in Cards");
		case "add-card":
			return openDrawer("cards");
		case "components":
			return openDrawer("components");
		case "picture":
			return $("#cv-file").click();
		case "present":
			return startPresent();
		case "code":
			return openCode();
		case "fold-all":
			return (await loadFold()).foldAll(true);
		case "open-all":
			return (await loadFold()).foldAll(false);
		case "export-png":
			return exportPicture("png", { all: true });
		case "export-svg":
			return exportPicture("svg", { all: true });
		case "new-page":
			return addPage();
		case "rename-page":
			return renamePage();
		case "delete-page":
			return deletePage();
	}
}

function closePops() {
	closePop();
	$("#cv-menu").hidden = true;
	$("#cv-menu-btn").setAttribute("aria-expanded", "false");
	closeIconFinder();
}

// ---- Opening and saving canvases -------------------------------------------------------

function showDoc(doc, { noteId = "", title = "", page = 0, view = null } = {}) {
	cv.doc = doc;
	cv.noteId = noteId;
	cv.title = title;
	cv.page = Math.max(0, Math.min(page || 0, doc.pages.length - 1));
	cv.selected.clear();
	cv.unsaved = false;
	cv.loaded = true;
	cv.docAt = noteId ? (state.notes.find((n) => n.id === noteId) || {}).updatedAt || "" : "";
	forgetHistory();
	markVersionBase();
	dom.title.value = title;
	setSaved(noteId ? "Card" : "");
	forgetRect();
	paintPages();
	touchAll();
	if (view && Number.isFinite(view.z)) {
		cv.view = { ...view };
		schedule();
	} else requestAnimationFrame(() => recenter({ animate: false }));
	hooks.code();
}

// Offline: the brand icons come down once, in a quiet moment while online, so
// the icon finder has them later with no connection (src/sw.js keeps them).
let brandsWarm = false;
function warmBrands() {
	if (brandsWarm || !navigator.onLine || (navigator.connection && navigator.connection.saveData)) return;
	brandsWarm = true;
	const go1 = () => loadBrands().catch(() => (brandsWarm = false));
	if ("requestIdleCallback" in window) requestIdleCallback(go1, { timeout: 8000 });
	else setTimeout(go1, 3000);
}

/** Opens the Canvas tab: a canvas card (`id`), or what was open last. */
export async function openCanvas(id = "") {
	const first = !active;
	active = true;
	warmBrands();
	document.documentElement.classList.add("cv-on");
	forgetRect();
	const token = ++loadToken;
	if (id) {
		if (cv.loaded && cv.noteId === id) return schedule();
		const n = state.notes.find((x) => x.id === id);
		if (!isCanvas(n)) {
			// Not a canvas (or gone): the Canvas as it was.
			history.replaceState(history.state, "", "#/canvas");
			return openCanvas("");
		}
		await flushSave();
		if (token !== loadToken) return;
		const last = await lastOpen();
		showDoc(JSON.parse(JSON.stringify(n.canvas)), { noteId: id, title: n.title || "", ...(last && last.noteId === id ? { page: last.page, view: last.view } : {}) });
		saveLast();
		return;
	}
	if (cv.loaded) {
		if (first) touchAll();
		return;
	}
	const last = await lastOpen();
	if (token !== loadToken) return;
	const n = last && last.noteId && state.notes.find((x) => x.id === last.noteId);
	if (isCanvas(n)) {
		showDoc(JSON.parse(JSON.stringify(n.canvas)), { noteId: n.id, title: n.title || "", page: last.page, view: last.view });
		return;
	}
	const scratch = await loadScratch();
	if (token !== loadToken) return;
	showDoc(scratch.doc, { title: scratch.title, page: last && !last.noteId ? last.page : 0, view: last && !last.noteId ? last.view : null });
}

/** Leaving the Canvas tab: what waits is saved, and Cards shows the canvas's card as it is now. */
export function closeCanvas() {
	if (!active) return;
	presentCode?.exitPresent();
	active = false;
	loadToken++;
	document.documentElement.classList.remove("cv-on");
	if (document.documentElement.classList.contains("cv-full")) setFull(false);
	if (isEditing()) commitEdit();
	closeNote();
	closePops();
	closeDrawer();
	flushSave().then(() => {
		if (threadStale) {
			clearThreadStale();
			renderThread({ keepScroll: true });
		}
	});
	saveLast();
}

function newCanvas() {
	const start = async () => {
		await flushSave();
		if (!cv.noteId) await saveScratch(newDoc(), "");
		showDoc(newDoc(), {});
		history.replaceState(history.state, "", "#/canvas");
		saveLast();
		toast("A new canvas");
	};
	const hasStuff = cv.doc.pages.some((p) => p.elements.length);
	if (!cv.noteId && hasStuff) {
		showSheet({
			title: "Start a new canvas?",
			text: "This canvas isn't a card yet. Save it as a card to keep it, or let it go.",
			actions: [
				{ label: "Save as a card first", style: "dark", onClick: async () => (await saveAsCard()) && start() },
				{ label: "Let it go", style: "outline-danger", onClick: start },
				{ label: "Cancel", style: "white" },
			],
		});
		return;
	}
	start();
}

/** Makes the board a card of its own (type:canvas); from then on it saves into it. */
async function saveAsCard() {
	if (isEditing()) commitEdit();
	if (cv.noteId) return true;
	const now = new Date();
	const doc = JSON.parse(JSON.stringify({ ...cv.doc, updatedAt: now.toISOString() }));
	const title = cv.title.trim() || `Canvas, ${now.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
	const note = { id: uid(), title, body: docText(doc), createdAt: now.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(now), canvas: doc };
	await saveNoteChange(note, { source: "canvas" });
	state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	await saveScratch(newDoc(), "");
	cv.noteId = note.id;
	cv.title = title;
	dom.title.value = title;
	cv.unsaved = false;
	cv.docAt = note.updatedAt;
	history.replaceState(history.state, "", `#/canvas/${note.id}`);
	saveLast();
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	setSaved("Card");
	toast("Saved as a card. It saves itself from now on.");
	return true;
}

// A newer copy of this canvas's card came from another device.
function onSynced() {
	if (!active || !cv.noteId || cv.unsaved || inChange() || isEditing()) return;
	const n = state.notes.find((x) => x.id === cv.noteId);
	if (!n) {
		cv.noteId = "";
		cv.unsaved = true;
		saveNow();
		history.replaceState(history.state, "", "#/canvas");
		toast("This canvas's card was deleted; the canvas stays here");
		return;
	}
	if (!isCanvas(n) || !n.updatedAt || n.updatedAt <= cv.docAt) return;
	const view = { ...cv.view };
	showDoc(JSON.parse(JSON.stringify(n.canvas)), { noteId: n.id, title: n.title || "", page: cv.page, view });
	toast("Updated from your other device", 1400);
}

// ---- Things put on the board ---------------------------------------------------------------

/** The middle of the board on screen, as a board point. */
function middle() {
	const b = svgRect();
	return toBoard(b.left + b.width / 2, b.top + b.height / 2);
}

function place(el, at = middle()) {
	el.x = snap(at[0] - el.w / 2, cv.snap);
	el.y = snap(at[1] - el.h / 2, cv.snap);
	change(() => els().push(el));
	select([el.id]);
}

function openIcon(at, el) {
	iconSpot = at || null;
	const current = el && el.type === "icon" ? el : null;
	openIconFinder({
		current: current ? current.icon : "",
		onPick: ({ icon, nodes, filled }) => {
			if (cv.tool === "icon") setTool("select");
			if (current) {
				change(() => Object.assign(current, { icon, nodes, filled }));
				return;
			}
			const elNew = makeElement("icon", { icon, nodes, filled, w: 48, h: 48, ...lastStyle.icon });
			place(elNew, iconSpot || middle());
		},
	});
	setTimeout(() => {
		// Closed without a pick: the tool goes back.
		const check = () => {
			if (iconFinderOpen()) return setTimeout(check, 300);
			if (cv.tool === "icon") setTool("select");
		};
		check();
	}, 300);
}

// Cards and boxes go on the board in their own design, as tall as they stand at that width.
const REAL_SIZE = 224;
function realSize(kind, id) {
	const h = realHeight(kind, id, { notes: notesMap(), boxes: boxesMap() }, dom.root, REAL_SIZE);
	return h || (kind === "card" ? 160 : 260);
}

function addBox(id, at) {
	const appearance = $("#cv-appearance").value;
	place(makeElement("box", { boxId: id, appearance, w: REAL_SIZE, h: appearance === "compact" ? 140 : realSize("box", id) }), at);
}

function addCard(id, at) {
	const appearance = $("#cv-appearance").value;
	place(makeElement("card", { noteId: id, appearance, w: REAL_SIZE, h: appearance === "compact" ? 150 : realSize("card", id) }), at);
}

async function addPictures(files, at = middle()) {
	const pics = [...files].filter((f) => f.type.startsWith("image/"));
	const doc = cv.doc, page = currentPage();
	let x = 0;
	for (const f of pics) {
		let src;
		try {
			src = await fileToDataURL(f, { profile: "canvas" });
			// Vectors are rasterized for the board; animation keeps its original frames.
			if (/^data:image\/svg\+xml[;,]/i.test(src)) {
				const png = await rasterize(src);
				if (!png) throw new Error("This picture couldn't be read");
				const blob = await (await fetch(png)).blob();
				src = await fileToDataURL(blob, { profile: "canvas" });
			}
			if (!src || src.length > CANVAS_IMAGE_CHARS || !/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(src)) throw new Error("This picture couldn't be made small enough for the canvas");
		} catch (error) {
			toast(error.message || "This picture couldn't be inserted");
			continue;
		}
		if (!active || cv.doc !== doc || currentPage() !== page) return;
		const size = await imageSize(src);
		if (!active || cv.doc !== doc || currentPage() !== page) return;
		const k = Math.min(1, 420 / Math.max(size.w, size.h, 1));
		const el = makeElement("image", { src, w: Math.round(size.w * k), h: Math.round(size.h * k), iw: size.w, ih: size.h });
		place(el, [at[0] + x, at[1]]);
		x += el.w + GRID;
	}
}

function imageSize(src) {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve({ w: img.naturalWidth || 200, h: img.naturalHeight || 200 });
		img.onerror = () => resolve({ w: 200, h: 200 });
		img.src = src;
	});
}

async function rasterize(src) {
	const img = new Image();
	img.src = src;
	try {
		await img.decode();
	} catch (_) {
		return "";
	}
	const k = Math.min(1, 1600 / Math.max(img.naturalWidth || 400, img.naturalHeight || 400));
	const c = document.createElement("canvas");
	c.width = Math.max(1, Math.round((img.naturalWidth || 400) * k));
	c.height = Math.max(1, Math.round((img.naturalHeight || 400) * k));
	c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
	return c.toDataURL("image/png");
}

function addText(text, at = middle()) {
	const el = makeElement("text", { text: text.slice(0, 4000), ...lastStyle.text });
	Object.assign(el, textBox(el));
	place(el, at);
}

/** Pastes elements (copies, with new ids) around a point. */
function pasteEls(list, at) {
	const box = boundsOf(list);
	if (!box) return;
	const dx = at ? snap(at[0] - box.w / 2, cv.snap) - box.x : 0;
	const dy = at ? snap(at[1] - box.h / 2, cv.snap) - box.y : 0;
	const copies = cloneElements(list, dx, dy);
	change(() => els().push(...copies));
	select(copies.map((c) => c.id));
	fillIcons(copies);
}

/** Icons from code or a paste that have only a name get their drawing. */
async function fillIcons(list) {
	const need = list.filter((e) => e.type === "icon" && e.icon && !e.nodes.length);
	if (!need.length) return;
	try {
		if (need.some((e) => e.icon.startsWith("lucide:"))) await loadIconSet();
		const brands = need.some((e) => e.icon.startsWith("brand:")) ? await loadBrands() : [];
		for (const e of need) {
			if (e.icon.startsWith("lucide:")) e.nodes = iconNodesNow(e.icon.slice(7));
			else {
				const b = brands.find((x) => x.slug === e.icon.slice(6));
				if (b) {
					e.nodes = [["path", { d: b.path }]];
					e.filled = true;
				}
			}
		}
		touchAll();
		cv.unsaved = true;
		saveNow();
	} catch (_) {
		/* offline: they show as a dashed box until online */
	}
}

// ---- Comments --------------------------------------------------------------------------------

function openComment(el, { isNew = false } = {}) {
	closePops();
	noteOpen = { id: el.id, isNew };
	const box = $("#cv-note");
	const ta = $("#cv-note-text");
	ta.value = el.text || "";
	$("#cv-note-num").textContent = `Pin ${pinNum(el.id)}`;
	$("#cv-note-when").textContent = el.createdAt ? new Date(el.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
	box.hidden = false;
	const root = dom.root.getBoundingClientRect();
	const [sx, sy] = toScreen(el.x + el.w, el.y);
	box.style.left = `${Math.max(8, Math.min(root.width - box.offsetWidth - 8, sx - root.left + 8))}px`;
	box.style.top = `${Math.max(8, Math.min(root.height - box.offsetHeight - 8, sy - root.top))}px`;
	setTimeout(() => ta.focus({ preventScroll: true }), 30);
}

function closeNote() {
	if (!noteOpen) return;
	const { id, isNew } = noteOpen;
	noteOpen = null;
	$("#cv-note").hidden = true;
	const el = elsById().get(id);
	const text = $("#cv-note-text").value;
	if (!el) return;
	if (!text.trim() && isNew) {
		change(() => {
			const list = els();
			list.splice(list.indexOf(el), 1);
		});
		cv.selected.delete(id);
		schedule();
		return;
	}
	if (text !== el.text) change(() => (el.text = text));
}

// ---- The drawer: cards and components ----------------------------------------------------

function openDrawer(mode) {
	closePops();
	drawerLimit = 80;
	drawerMode = mode;
	$("#cv-appearance-label").hidden = mode === "components";
	const d = $("#cv-cards");
	d.hidden = false;
	const text = { cards: ["Add cards", "Find a card", "Tap a card to add it, or drag it onto the board."], shelves: ["Add shelves", "Find a box", "Tap a box of the Shelf to add it, or drag it onto the board."], components: ["Components", "Find a component", "Pick elements and press Ctrl+K (or More › Create component) to make one. Tap to add, or drag onto the board."] }[mode];
	d.setAttribute("aria-label", text[0]);
	$("#cv-cards-search").placeholder = text[1];
	$("#cv-cards-search").value = "";
	d.querySelector(".cv__drawer-hint").textContent = text[2];
	paintDrawer();
	if (matchMedia("(hover: hover)").matches) $("#cv-cards-search").focus();
}

/** Hides a panel; if the keys were in it, they come back to the board (so shortcuts work again). */
function hidePanel(el) {
	const had = el.contains(document.activeElement);
	el.hidden = true;
	if (had) dom.root.focus({ preventScroll: true });
}

function closeDrawer() {
	drawerFaces?.disconnect();
	hidePanel($("#cv-cards"));
}

const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);

async function paintDrawer() {
	drawerFaces?.disconnect();
	const list = $("#cv-cards-list");
	const query = $("#cv-cards-search").value;
	const q = words(query);
	if (drawerMode === "shelves") {
		const found = boxesMatching(query).map((r) => r.box);
		list.innerHTML = found.length
			? found.map((b) => `<li><button type="button" class="cv-drawer-item" draggable="true" data-cv-box="${esc(b.id)}"><span class="cv-drawer-item__icon">${ICONS.shelf}</span><span class="cv-drawer-item__title">${esc(b.name)}</span><span class="cv-drawer-item__type">${b.cards.length} card${b.cards.length === 1 ? "" : "s"}</span></button></li>`).join("")
			: `<li class="cv-drawer-empty">${state.boxes.length ? "No boxes found." : "No boxes yet: make one on the Shelf."}</li>`;
		fillDrawerFaces(list, "box");
		return;
	}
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
		fillDrawerFaces(list, "card");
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

function fillDrawerFaces(list, kind) {
	if ($("#cv-appearance").value !== "original") return;
	// A long library should not build every rich face before the drawer opens.
	const pending = new WeakMap();
	drawerFaces = new IntersectionObserver((entries) => {
		for (const e of entries) {
			if (!e.isIntersecting) continue;
			const item = pending.get(e.target);
			e.target.append(kind === "card" ? tileEl(item) : boxFaceEl(item, 224));
			drawerFaces.unobserve(e.target);
		}
	}, { root: list, rootMargin: "160px" });
	for (const button of list.querySelectorAll(".cv-drawer-item")) {
		const item = kind === "card" ? notesMap().get(button.dataset.card) : boxesMap().get(button.dataset.cvBox);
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

// ---- Components (Ctrl+K) ---------------------------------------------------------------------
//
// What's picked, kept by name to put on any canvas again: the copy placed is
// a group, picked and moved as one. Synced to your other devices with the
// settings (models/synced-settings.js).

const COMPONENTS = "canvasComponents";

async function loadComponents() {
	if (components) return components;
	const rows = await db.getSetting(COMPONENTS, []);
	components = (Array.isArray(rows) ? rows : [])
		.filter((c) => c && typeof c.id === "string" && typeof c.name === "string" && Array.isArray(c.elements))
		.map((c) => ({ id: c.id, name: c.name.slice(0, 120), createdAt: c.createdAt || "", elements: c.elements.map(normalizeElement).filter(Boolean) }))
		.filter((c) => c.elements.length);
	return components;
}

function createComponent() {
	const sel = selectedEls();
	if (!sel.length) return toast("Pick what goes in the component first");
	// Lines between the picked things come along, held to them.
	const ids = new Set(sel.map((e) => e.id));
	const list = els().filter((e) => ids.has(e.id) || (isLinear(e) && e.from && e.to && ids.has(e.from.id) && ids.has(e.to.id)));
	const first = sel.find((e) => e.type === "frame" || e.type === "text" || (e.type === "shape" && e.text));
	askText({
		title: "Create component",
		text: "Keep these to use again on any canvas (Components, in the canvas menu).",
		value: (first && (first.name || first.text) ? (first.name || first.text).split("\n")[0].slice(0, 40) : "") || `Component ${(components ? components.length : 0) + 1}`,
		label: "Component name",
		action: "Create",
		onDone: async (name) => {
			const all = await loadComponents();
			const group = list.length > 1 ? newId("g") : "";
			const kept = JSON.parse(JSON.stringify(list)).map((e) => {
				delete e.locked;
				return e;
			});
			if (group) groupInto(kept, group);
			all.unshift({ id: newId("c"), name, createdAt: new Date().toISOString(), elements: kept });
			await db.setSetting(COMPONENTS, all);
			// The ones on the board become one group too.
			if (group) change(() => groupInto(list, group));
			toast(`Component “${name}” created`);
		},
	});
}

async function addComponent(id, at) {
	const c = (await loadComponents()).find((x) => x.id === id);
	if (!c) return;
	pasteEls(c.elements, at || middle());
}

async function deleteComponent(id) {
	const all = await loadComponents();
	const c = all.find((x) => x.id === id);
	if (!c) return;
	showSheet({
		tone: "danger",
		title: "Delete component?",
		text: `“${c.name}” goes from Components. Copies already on canvases stay.`,
		actions: [
			{
				label: "Delete",
				style: "ghost",
				onClick: async () => {
					components = all.filter((x) => x.id !== id);
					await db.setSetting(COMPONENTS, components);
					paintDrawer();
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

// ---- Code ---------------------------------------------------------------------------------------

// The guide and its examples are read only when asked for (How to).
let guideCode = null;
const loadGuide = async () => (guideCode ||= await import("../../views/canvas/code-guide.js"));
// Folding and its motion, loaded at the first fold.
let foldCode = null;
const loadFold = async () => (foldCode ||= await import("./fold.js"));
// Presenting (Alt+P) is read when first wanted.
let presentCode = null;
async function startPresent() {
	if (cv.present) return;
	presentCode ||= await import("./present.js");
	presentCode.enterPresent();
}

// The panel speaks the canvas's own code (every page, nothing left out) or
// one page in Mermaid, D2 or JSON Canvas (models/canvas-langs.js, loaded when
// first asked for).
let codeTimer = 0;
let codeLang = "sy";
let langs = null;
const loadLangs = async () => (langs ||= await import("../../models/canvas-langs.js"));
/** How wide a new shape's words are, so it is made to fit them. */
const labelWidth = (s) => textWidth(s, "sans", 20);

const CODE_HINT = {
	sy: "The picture as text: change it, then Apply.",
	mermaid: "This page as a Mermaid flowchart or mind map. Drawings, pictures, icons and comments stay as they are.",
	d2: "This page as D2. Drawings, pictures, icons and comments stay as they are.",
	jsoncanvas: "This page as JSON Canvas, as Obsidian reads it. Drawings, pictures, icons and comments stay as they are.",
};

async function showCode() {
	const lang = codeLang;
	const text = lang === "sy" ? docCode(cv.doc) : (await loadLangs()).pageCode(lang, els(), { notes: notesMap(), boxes: boxesMap() });
	if (lang === codeLang) $("#cv-code-text").value = text;
}
function setCodeLang(lang) {
	codeLang = lang;
	$("#cv-code-lang").value = lang;
	$("#cv-code-hint").textContent = CODE_HINT[lang];
	$("#cv-code-errors").textContent = "";
	return showCode();
}
function openCode() {
	closePops();
	$("#cv-code").hidden = false;
	setCodeLang(codeLang);
}
function paintCode() {
	if ($("#cv-code").hidden || document.activeElement === $("#cv-code-text")) return;
	clearTimeout(codeTimer);
	codeTimer = setTimeout(() => {
		if (document.activeElement !== $("#cv-code-text")) showCode();
	}, 250);
}

const showCodeErrors = (errors) => {
	$("#cv-code-errors").textContent = errors.length ? errors.map((e) => `Line ${e.line}: ${e.why}`).join(" · ") : "";
};

/** Mermaid, D2 or JSON Canvas laid over this page: what was here keeps its place, and undo brings it back. */
async function applyLang() {
	const { readCode } = await loadLangs();
	const before = elsById();
	const { elements, errors } = readCode(codeLang, $("#cv-code-text").value, els(), { measure: labelWidth });
	showCodeErrors(errors);
	if (!elements) return toast("That couldn't be read: the page is as it was");
	// Texts that are new, or whose words changed, are measured again.
	fitTexts(elements.filter((e) => e.type === "text" && (!before.get(e.id) || before.get(e.id).text !== e.text)));
	const empty = !els().length;
	change(() => {
		currentPage().elements = elements;
	});
	cv.selected.clear();
	if (empty) requestAnimationFrame(() => recenter());
	toast(errors.length ? `Applied, but ${errors.length} line${errors.length === 1 ? " was" : "s were"} left out` : "Applied");
}

/** Text written as code has no size yet: measured here. */
function fitTexts(list) {
	for (const el of list) if (el.type === "text") Object.assign(el, textBox(el));
}

function applyCode({ toLast = false } = {}) {
	if (codeLang !== "sy") return applyLang();
	const { doc, errors } = parseCode($("#cv-code-text").value, cv.doc);
	fitTexts(doc.pages.flatMap((p) => p.elements));
	const pageId = currentPage().id;
	const keep = doc.pages.findIndex((p) => p.id === pageId);
	cv.doc = { ...doc, updatedAt: new Date().toISOString() };
	cv.page = toLast ? doc.pages.length - 1 : keep >= 0 ? keep : Math.min(cv.page, doc.pages.length - 1);
	cv.selected.clear();
	forgetHistory();
	touchAll();
	paintPages();
	if (toLast) requestAnimationFrame(() => recenter({ animate: false }));
	cv.unsaved = true;
	saveNow();
	fillIcons(doc.pages.flatMap((p) => p.elements));
	showCodeErrors(errors);
	toast(errors.length ? `Applied, but ${errors.length} line${errors.length === 1 ? " was" : "s were"} left out` : "Applied");
}

// ---- Keys, copy and paste, dropping -------------------------------------------------------------

const clipCode = (list) => list.map(elementCode).join("\n");

function copySelection() {
	const sel = selectedEls();
	if (!sel.length) return false;
	// A copied frame takes what is inside it.
	const list = withHeld(els(), sel);
	clip = { els: JSON.parse(JSON.stringify(list)), code: clipCode(list), pastes: 0, at: Date.now() };
	return true;
}

/** What a paste would put down now: this canvas's copied elements, or a card or box copied elsewhere. */
const pasteNow = () => pasteSource({ clip, item: copiedItem(), notes: state.notes, boxes: state.boxes });

/** Pastes the last copy with its middle at a board point. Returns false when there's nothing to paste. */
function pasteAt(at) {
	const src = pasteNow();
	if (!src) return false;
	if (src.kind === "card") addCard(src.id, at);
	else if (src.kind === "box") addBox(src.id, at);
	else pasteEls(clip.els, at);
	return true;
}

function onKey(e) {
	if (!active || !document.documentElement.classList.contains("cv-on")) return;
	if (isSheetOpen() || !$("#lift").hidden) return;
	if (typing(e.target)) return;
	const mod = e.ctrlKey || e.metaKey;
	const k = e.key.toLowerCase();
	// Alt+P presents (the tools step aside), Alt+E goes back to editing; while presenting, the keys are its own.
	if (e.altKey && !mod && (e.code === "KeyP" || e.code === "KeyE")) {
		e.preventDefault();
		if (e.code === "KeyP") startPresent();
		else presentCode?.exitPresent();
		return;
	}
	if (cv.present) return presentCode?.keys(e);
	if (e.altKey && !mod && (e.code === "KeyC" || e.code === "KeyS")) {
		e.preventDefault();
		openDrawer(e.code === "KeyC" ? "cards" : "shelves");
		return;
	}
	if (e.altKey && !mod && e.code === "KeyL") {
		e.preventDefault();
		const locked = toggleLock();
		if (locked === true) toast("Locked (Alt+L to unlock)", 1200);
		else if (locked === false) toast("Unlocked", 1000);
		return;
	}
	if (mod) {
		// Ctrl/Cmd + B, I, U and Shift+X style the picked texts and shapes.
		const style = TEXT_KEYS[e.shiftKey ? `+${e.code}` : e.code];
		if (style && toggleTextStyle(style)) {
			e.preventDefault();
			paintUndo();
			return;
		}
		if (k === "z" && !e.shiftKey) undo();
		else if ((k === "z" && e.shiftKey) || k === "y") redo();
		else if (k === "d") duplicate();
		else if (k === "k") createComponent();
		else if (k === "g") {
			if (e.shiftKey) ungroupSelected();
			else groupSelected();
		}
		else if (k === "a") select(visibleEls().map((x) => x.id));
		else if (k === "=" || k === "+") zoomTo(cv.view.z * 1.2);
		else if (k === "-") zoomTo(cv.view.z / 1.2);
		else if (k === "0") zoomTo(1);
		else if (k === "]") reorder(e.shiftKey ? "front" : "forward");
		else if (k === "[") reorder(e.shiftKey ? "back" : "backward");
		else if (k === "s") saveNow();
		else return; // c, x, v: the copy, cut and paste events below
		e.preventDefault();
		paintUndo();
		return;
	}
	if (e.altKey) return;
	if (k === "p") {
		e.preventDefault();
		$("#cv-file").click();
		return;
	}
	if (k === "delete" || k === "backspace") {
		e.preventDefault();
		deleteSelected();
		return;
	}
	if (k === "escape") {
		if (!$("#cv-pop").hidden || !$("#cv-menu").hidden) closePops();
		else if (!$("#cv-code").hidden) hidePanel($("#cv-code"));
		else if (!$("#cv-cards").hidden) closeDrawer();
		else if (cv.tool !== "select") setTool("select");
		else deselect();
		return;
	}
	if (k === "enter" && cv.selected.size === 1) {
		const el = selectedEls()[0];
		if (el.type === "text" || el.type === "shape" || el.type === "frame") {
			e.preventDefault();
			startEdit(el);
		} else if (el.type === "comment") openComment(el);
		return;
	}
	if (k.startsWith("arrow") && cv.selected.size) {
		e.preventDefault();
		const step = e.shiftKey ? GRID : 1;
		const dx = k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
		const dy = k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
		change(() =>
			selectedEls()
				.filter((x) => !x.locked)
				.forEach((x) => {
					x.x += dx;
					x.y += dy;
					if (isLinear(x)) {
						x.x1 += dx;
						x.x2 += dx;
						x.y1 += dy;
						x.y2 += dy;
					}
				}),
		);
		return;
	}
	if (e.shiftKey && (e.key === "!" || e.code === "Digit1")) {
		recenter();
		return;
	}
	if (e.code === "KeyZ" || k === "z") {
		e.preventDefault();
		if (!e.repeat) setSnap(!cv.snap);
		return;
	}
	if (KEY_TOOL[k] && !e.shiftKey) {
		e.preventDefault();
		setTool(KEY_TOOL[k]);
	}
}

function onCopy(e, cut) {
	if (!active || typing(e.target) || isSheetOpen()) return;
	if (!copySelection()) return;
	e.preventDefault();
	// The copy is also code, so it pastes into any text (and back into a canvas).
	e.clipboardData.setData("text/plain", clip.code);
	if (cut) deleteSelected();
}

async function onPaste(e) {
	if (!active || typing(e.target) || isSheetOpen()) return;
	const data = e.clipboardData;
	if (!data) return;
	const files = [...(data.files || [])].filter((f) => f.type.startsWith("image/"));
	const text = data.getData("text/plain");
	e.preventDefault();
	if (files.length) return addPictures(files);
	// A card or box copied from Cards or the Shelf (its words are on the clipboard).
	const item = copiedItem();
	const src = pasteNow();
	if (item && src && src.kind === item.kind && text === item.text) return pasteAt(middle());
	if (clip && text === clip.code) {
		clip.pastes++;
		const box = boundsOf(clip.els);
		pasteEls(clip.els, [box.x + box.w / 2 + 24 * clip.pastes, box.y + box.h / 2 + 24 * clip.pastes]);
		return;
	}
	if (!text) return;
	// A Mermaid diagram or a JSON Canvas pasted: drawn where the page is looking.
	if (/^\s*(?:%%|flowchart\b|graph\b|mindmap\b|\{)/i.test(text)) {
		const { readCode, sniffLang } = await loadLangs();
		const lang = sniffLang(text);
		const drawn = lang ? readCode(lang, text, [], { measure: labelWidth }).elements : null;
		if (drawn && drawn.length) {
			fitTexts(drawn);
			return pasteEls(drawn, middle());
		}
	}
	// Canvas code pasted: the picture it says.
	const { doc, errors } = parseCode(text);
	const pasted = doc.pages.flatMap((p) => p.elements);
	fitTexts(pasted);
	if (pasted.length && errors.length < pasted.length && /^(?:#|page |[a-z]+ #)/m.test(text.trim())) return pasteEls(pasted, middle());
	addText(text.trim());
}

function onDrop(e) {
	if (!active) return;
	e.preventDefault();
	dom.root.classList.remove("is-drop");
	const at = toBoard(e.clientX, e.clientY);
	const dt = e.dataTransfer;
	const box = dt.getData("application/x-sy-box");
	if (box) return addBox(box, at);
	const card = dt.getData("application/x-sy-card");
	const comp = dt.getData("application/x-sy-component");
	if (card) return addCard(card, at);
	if (comp) return addComponent(comp, at);
	if (dt.files && dt.files.length) {
		const pics = [...dt.files].filter((f) => f.type.startsWith("image/"));
		if (!pics.length) return toast("Only pictures can go on the canvas");
		return addPictures(pics, at);
	}
	const text = dt.getData("text/plain") || dt.getData("text/uri-list");
	if (text) addText(text.trim(), at);
}

// ---- Wiring ---------------------------------------------------------------------------------------

export function initCanvas() {
	cv.doc ||= newDoc();
	initCore();
	initPointer();
	initToolbar();
	paintTools();
	paintView();
	$("#cv-menu-btn").innerHTML = ICONS.more;
	$("#cv-code-close").innerHTML = ICONS.close;
	$("#cv-cards-close").innerHTML = ICONS.close;
	dom.root.dataset.inHand = cv.tool;
	const loadSnap = () =>
		db.getSetting("canvasSnap", true).then((v) => {
			cv.snap = v !== false;
			$("[data-snap]")?.setAttribute("aria-pressed", String(cv.snap));
		});
	loadSnap();
	// Changed on another device and synced in (models/synced-settings.js).
	window.addEventListener("sy-settings-synced", async (e) => {
		const keys = e.detail || [];
		if (keys.includes("canvasSnap")) loadSnap();
		if (keys.includes("canvasComponents")) components = null; // read again when next wanted
		// The board not yet saved as a card: shown as it came in, unless it's
		// open here with changes of its own still saving (those are newer, and win).
		if (keys.includes("canvasScratch") && cv.loaded && !cv.noteId && !cv.unsaved) {
			const scratch = await loadScratch();
			if (cv.noteId || cv.unsaved) return;
			showDoc(scratch.doc, { title: scratch.title, page: Math.min(cv.page, scratch.doc.pages.length - 1), view: cv.view });
		}
	});

	pointerHooks.setTool = setTool;
	pointerHooks.contextMenu = openElementMenu;
	pointerHooks.emptyMenu = (x, y, at) => {
		if (!pasteNow()) return false;
		openPlaceMenu(x, y, () => pasteAt(at));
		return true;
	};
	hooks.appearance = (el, appearance) => {
		el.appearance = appearance;
		el.h = appearance === "compact" ? (el.type === "box" ? 140 : 150) : realSize(el.type === "box" ? "box" : "card", el.boxId || el.noteId) * el.w / REAL_SIZE;
	};
	pointerHooks.openIcon = openIcon;
	pointerHooks.openComment = openComment;
	pointerHooks.openCard = (el) => {
		if (!el) return;
		if (el.type === "box") return state.boxes.some((b) => b.id === el.boxId) ? go(`shelf/${el.boxId}`) : toast("This box is gone");
		if (el.noteId) state.notes.some((n) => n.id === el.noteId) ? go(`note/${el.noteId}`) : toast("This card is gone");
	};
	pointerHooks.closePops = () => {
		closePops();
		closeNote();
	};
	hooks.code = paintCode;
	pointerHooks.fold = async (id) => (await loadFold()).toggleFold(id);
	pointerHooks.crop = async (el) => (await import("./crop.js")).startCrop(el);
	pointerHooks.layout = async (ids, mode, gap) => (await loadFold()).setFrameLayout(ids, mode, gap);
	// Frames with an auto layout take in what was moved or resized, in the same undo step when the code is in.
	pointerHooks.reflow = (moved) => {
		if (!els().some((e) => e.type === "frame" && e.layout)) return;
		if (foldCode) foldCode.reflowAll(false, moved);
		else loadFold().then((m) => m.reflowAll(true, moved));
	};
	pointerHooks.organize = async (id) => (await loadFold()).organizeMind(id) || toast("These branches join up in more than one way, so they can't be set in order");
	hooks.rename = (el) => startEdit(el, { field: "name" });
	hooks.component = createComponent;
	const paintBar = hooks.bar;
	hooks.bar = () => {
		paintBar();
		paintUndo();
	};

	$("#cv-tools").addEventListener("click", (e) => {
		if (e.target.closest("[data-picture]")) return $("#cv-file").click();
		const b = e.target.closest(".cv-tool[data-tool]");
		if (b) return setTool(b.dataset.tool);
		const add = e.target.closest("[data-add]");
		if (add) return openDrawer(add.dataset.add);
		if (e.target.closest("[data-snap]")) setSnap(!cv.snap);
	});
	$("#cv-view").addEventListener("click", (e) => {
		const b = e.target.closest("[data-view]");
		if (!b) return;
		const v = b.dataset.view;
		if (v === "undo") undo();
		else if (v === "redo") redo();
		else if (v === "in") zoomTo(cv.view.z * 1.25);
		else if (v === "out") zoomTo(cv.view.z / 1.25);
		else if (v === "reset") zoomTo(1);
		else if (v === "recenter") recenter();
		else if (v === "full") setFull(!document.documentElement.classList.contains("cv-full"));
		paintUndo();
	});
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
		toggleMenu(true);
	});
	// Versions: the board as it was (read when first opened).
	$("#cv-versions-btn").addEventListener("click", async () => (await import("./versions.js")).toggleVersions());
	$("#cv-menu-btn").addEventListener("click", (e) => {
		e.stopPropagation();
		toggleMenu();
	});
	$("#cv-menu").addEventListener("click", (e) => {
		const b = e.target.closest("[data-cv-menu]");
		if (b) onMenu(b.dataset.cvMenu);
	});
	$("#cv-menu").addEventListener("keydown", onMenuKey);
	document.addEventListener("pointerdown", (e) => {
		if (!$("#cv-menu").hidden && !e.target.closest("#cv-menu, #cv-menu-btn")) toggleMenu(false);
		// Taps on the board close it themselves (pointer.js), after any new pin is down.
		if (noteOpen && !e.target.closest("#cv-note, #cv-svg")) closeNote();
	});
	dom.title.addEventListener("input", () => {
		cv.title = dom.title.value;
		cv.unsaved = true;
		setSaved("Saving…");
		clearTimeout(dom.title._t);
		dom.title._t = setTimeout(saveNow, 700);
	});
	dom.title.addEventListener("keydown", (e) => {
		if (e.key === "Enter") dom.title.blur();
	});

	// Comments.
	$("#cv-note-text").addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) closeNote();
	});
	$("#cv-note-del").addEventListener("click", () => {
		if (!noteOpen) return;
		const id = noteOpen.id;
		noteOpen = null;
		$("#cv-note").hidden = true;
		cv.selected = new Set([id]);
		deleteSelected();
	});

	// Code.
	$("#cv-code-close").addEventListener("click", () => hidePanel($("#cv-code")));
	$("#cv-code-apply").addEventListener("click", () => applyCode());
	$("#cv-code-learn").addEventListener("click", async () => {
		const guide = $("#cv-code-guide");
		const open = guide.hidden;
		if (open && !guide.innerHTML) guide.innerHTML = (await loadGuide()).codeGuideHTML();
		guide.hidden = !open;
		$("#cv-code-learn").setAttribute("aria-expanded", String(open));
		$("#cv-code-learn").classList.toggle("cv__code-btn--on", open);
	});
	$("#cv-code-guide").addEventListener("click", async (e) => {
		const b = e.target.closest("[data-example]");
		if (!b) return;
		const ex = (await loadGuide()).EXAMPLES.find((x) => x.id === b.dataset.example);
		if (!ex) return;
		// The example goes on a page of its own, after the others.
		// The examples are canvas code, whatever language the panel was showing.
		codeLang = "sy";
		$("#cv-code-lang").value = "sy";
		$("#cv-code-hint").textContent = CODE_HINT.sy;
		const ta = $("#cv-code-text");
		ta.value = `${docCode(cv.doc).trimEnd()}\n\n${ex.code}\n`;
		applyCode({ toLast: true });
		$("#cv-code-guide").hidden = true;
		$("#cv-code-learn").setAttribute("aria-expanded", "false");
		$("#cv-code-learn").classList.remove("cv__code-btn--on");
		ta.scrollTop = ta.scrollHeight;
	});
	$("#cv-code-lang").addEventListener("change", (e) => setCodeLang(e.target.value));
	$("#cv-code-copy").addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText($("#cv-code-text").value);
			toast("Code copied");
		} catch (_) {
			$("#cv-code-text").select();
		}
	});
	$("#cv-code-text").addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Escape") hidePanel($("#cv-code"));
		if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) applyCode();
	});

	// The drawer.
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
		if (del) return deleteComponent(del.dataset.componentDel);
		const boxBtn = e.target.closest("[data-cv-box]");
		if (boxBtn) {
			addBox(boxBtn.dataset.cvBox);
			if (matchMedia("(max-width: 640px)").matches) closeDrawer();
			return;
		}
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
		const boxBtn = e.target.closest("[data-cv-box]");
		if (boxBtn) e.dataTransfer.setData("application/x-sy-box", boxBtn.dataset.cvBox);
		else if (card) e.dataTransfer.setData("application/x-sy-card", card.dataset.card);
		else if (comp) e.dataTransfer.setData("application/x-sy-component", comp.dataset.component);
		e.dataTransfer.effectAllowed = "copy";
	});

	// Pictures from the device.
	$("#cv-file").addEventListener("change", (e) => {
		addPictures(e.target.files);
		e.target.value = "";
	});

	// Drag and drop onto the board.
	dom.root.addEventListener("dragover", (e) => {
		if (!active) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
		dom.root.classList.add("is-drop");
	});
	dom.root.addEventListener("dragleave", (e) => {
		if (!dom.root.contains(e.relatedTarget)) dom.root.classList.remove("is-drop");
	});
	dom.root.addEventListener("drop", onDrop);

	document.addEventListener("keydown", onKey);
	document.addEventListener("copy", (e) => onCopy(e, false));
	document.addEventListener("cut", (e) => onCopy(e, true));
	document.addEventListener("paste", onPaste);
	window.addEventListener("resize", () => {
		forgetRect();
		schedule();
	});
	window.addEventListener("sy-backup-done", onSynced);
	// Offline, the canvas keeps working and saving here; its bar says so (home's bar, with the pill, is hidden).
	const paintNet = () => dom.root.classList.toggle("is-offline", !!state.offline || !navigator.onLine);
	window.addEventListener("sy-network", paintNet);
	window.addEventListener("online", paintNet);
	window.addEventListener("offline", paintNet);
	paintNet();
	// The browser's own way out of full screen (Esc) leaves Fullscreen too.
	document.addEventListener("fullscreenchange", () => {
		if (!document.fullscreenElement && document.documentElement.classList.contains("cv-full")) setFull(false);
	});
	// The theme changed: the colors follow.
	new MutationObserver(() => active && touchAll()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
	// Leaving the app: saved at once.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") {
			if (isEditing()) commitEdit();
			flushSave();
			saveLast();
		}
	});
	window.addEventListener("pagehide", () => flushSave());
}
