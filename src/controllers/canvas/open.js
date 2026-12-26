// Opening and leaving the Canvas tab, a new canvas, saving one as a card, and a
// newer copy from another device.
import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
import { docText, newDoc } from "../../models/canvas.js";
import { cv } from "../../models/canvas-session.js";
import { uid } from "../../models/db.js";
import { isCanvas } from "../../models/note.js";
import { state } from "../../models/state.js";
import { dayKey } from "../../utils/dates.js";
import { loadBrands } from "../../views/canvas/brand-icons.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";
import { clearThreadStale, dom, flushSave, forgetHistory, forgetRect, hooks, inChange, lastOpen, loadScratch, markVersionBase, recenter, saveLast, saveNow, saveScratch, schedule, setSaved, threadStale, touchAll } from "./core.js";
import { commitEdit, isEditing } from "./typing.js";
import { closeNote } from "./comments.js";
import { closeDrawer } from "./drawer.js";
import { exitPresent } from "./late.js";
import { paintPages } from "./pages.js";
import { closePops } from "./panels.js";
import { setFull } from "./tools.js";

let loadToken = 0;

export function showDoc(doc, { noteId = "", title = "", page = 0, view = null } = {}) {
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
	const go1 = () => loadBrands().catch((e) => { report("The brand icons did not load", e, { level: "warn", part: "Canvas" }); brandsWarm = false; });
	if ("requestIdleCallback" in window) requestIdleCallback(go1, { timeout: 8000 });
	else setTimeout(go1, 3000);
}

/** Opens the Canvas tab: a canvas card (`id`), or what was open last. */
export async function openCanvas(id = "") {
	const first = !cv.active;
	cv.active = true;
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
	if (!cv.active) return;
	exitPresent();
	cv.active = false;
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

export function newCanvas() {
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
export async function saveAsCard() {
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
export function onSynced() {
	if (!cv.active || !cv.noteId || cv.unsaved || inChange() || isEditing()) return;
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
