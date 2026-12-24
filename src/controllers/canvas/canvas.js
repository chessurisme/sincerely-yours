// The Canvas tab (#/canvas, or #/canvas/<card id> for a canvas saved as a card):
// starts its parts and ties the board to them. Each part is a file beside this one:
// docs/wiki/canvas.md. The board itself is core.js (drawing, undo, saving) and
// pointer.js (touch).
// The board's own styles come with its code, not with the app (the board stays
// hidden until they're in: styles/pages/canvas.css).
import "../../styles/pages/canvas-board.css";
import { newDoc } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import { ICONS } from "../../views/canvas/icons.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { go } from "../route.js";
import { dom, flushSave, forgetRect, hooks, initCore, loadScratch, recenter, redo, saveLast, saveNow, schedule, setSaved, touchAll, undo, zoomTo } from "./core.js";
import { commitEdit, isEditing, startEdit } from "./typing.js";
import { initPointer } from "./pointer.js";
import { pointerHooks } from "./hand.js";
import { initToolbar, openElementMenu, openPlaceMenu } from "./toolbar.js";
import { copySelection, initClipboard, pasteAt, pasteNow } from "./clipboard.js";
import { initCode, paintCode } from "./code.js";
import { closeNote, initComments, openComment } from "./comments.js";
import { createComponent, forgetComponents } from "./components.js";
import { initDrawer, openDrawer } from "./drawer.js";
import { onKey } from "./keys.js";
import { hookFolds } from "./late.js";
import { initMenu, toggleMenu } from "./menu.js";
import { onSynced, showDoc } from "./open.js";
import { initPages } from "./pages.js";
import { closePops } from "./panels.js";
import { addPictures, middle, openIcon, REAL_SIZE, realSize } from "./place.js";
import { paintTools, paintUndo, paintView, setFull, setSnap, setTool } from "./tools.js";

// What index.js asks for once this is in.
export { closeCanvas, openCanvas } from "./open.js";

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
		if (keys.includes("canvasComponents")) forgetComponents();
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
	pointerHooks.copy = copySelection;
	pointerHooks.paste = () => pasteAt(middle());
	pointerHooks.canPaste = () => !!pasteNow();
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
	hookFolds();
	pointerHooks.crop = async (el) => (await import("./crop.js")).startCrop(el);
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
	// Versions: the board as it was (read when first opened).
	$("#cv-versions-btn").addEventListener("click", async () => (await import("./versions.js")).toggleVersions());
	initPages({ openMenu: () => toggleMenu(true) });
	initMenu();
	initComments();
	initCode();
	initDrawer();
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

	// Pictures from the device.
	$("#cv-file").addEventListener("change", (e) => {
		addPictures(e.target.files);
		e.target.value = "";
	});

	initClipboard();
	document.addEventListener("keydown", onKey);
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
	new MutationObserver(() => cv.active && touchAll()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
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
