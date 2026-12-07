// Quick Note, the doorway's shortcuts, and Display > Home backgrounds.
import { composer } from "../models/composer-session.js";
import { saveCurrentDraft } from "../models/drafts.js";
import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { refreshCollapsedHint } from "../views/composer/composer.js";
import { editorBody } from "../views/composer/elements.js";
import { $ } from "../views/dom.js";
import { door, doorPeek, draftEditorTab, openDoor, quickNote, renderQuickNote, richQuickNoteChanged, setPeek, useRichQuickNote } from "../views/door.js";
import { app } from "../views/elements.js";
import { dayKey } from "../utils/dates.js";
import { quickNoteQuery } from "../models/door.js";
import { openEditor, saveQuickNote } from "./composer/composer.js";
import { focusedTab, focusTab, openInNewTab } from "./strip.js";
import { isDrawer } from "../views/side.js";

// Surprise Me glows until it is opened on a day, then rests in gray till the
// next day. It can still be opened as often as wanted. The day is kept here,
// not in surprise.js, since that file only comes down on the first press.
const OPENED_KEY = "sy-surprise-opened";

/** Glowing when Surprise Me hasn't been opened today, gray when it has. */
function paintSurprise() {
	let opened = false;
	try {
		opened = localStorage.getItem(OPENED_KEY) === dayKey(new Date());
	} catch (_) {
		/* no storage: it keeps glowing */
	}
	$("#door-surprise").classList.toggle("door__surprise--opened", opened);
}

function markSurpriseOpened() {
	try {
		localStorage.setItem(OPENED_KEY, dayKey(new Date()));
		localStorage.removeItem("sy-surprise-day"); // the old daily count, no longer used
	} catch (_) {
		/* fine: it is gray for this visit only */
	}
	$("#door-surprise").classList.add("door__surprise--opened");
}

let keepQuickDraft = () => {};

function initQuickNote() {
	let draftTimer = 0;
	const flushDraft = () => {
		if (!draftTimer) return;
		clearTimeout(draftTimer);
		draftTimer = 0;
		refreshCollapsedHint();
		void saveCurrentDraft().catch(() => toast("Could not keep this draft on this device"));
	};
	const expand = () => {
		flushDraft();
		const tabId = draftEditorTab();
		if (tabId) {
			focusTab(tabId);
			if (composer.tabId === tabId && focusedTab()?.id === tabId) editorBody.focus();
		} else if (!quickNote.readOnly) openEditor(null, { focusEnd: true });
	};
	const expandIfFull = () => {
		if (!quickNote.readOnly && quickNote.scrollHeight > quickNote.clientHeight + 1) expand();
	};
	quickNote.addEventListener("input", (event) => {
		if (quickNote.readOnly) return;
		state.draft.body = quickNote.value;
		renderQuickNote();
		clearTimeout(draftTimer);
		draftTimer = setTimeout(flushDraft, 250);
		if (!event.isComposing) expandIfFull();
	});
	keepQuickDraft = flushDraft;
	quickNote.addEventListener("compositionend", expandIfFull);
	quickNote.addEventListener("blur", flushDraft);
	window.addEventListener("pagehide", flushDraft);

	// Rich text: the editor's code comes in on the first point or touch on
	// Quick Note, or when the app is idle, and then takes the textarea's place.
	const host = document.createElement("div");
	host.className = "door__rich";
	host.hidden = true;
	quickNote.after(host);
	const upgrade = async () => {
		const { createLazyBodyEditor, preloadEditor } = await import("../views/editor/lazy-editor.js");
		await preloadEditor();
		const rich = createLazyBodyEditor(host);
		const options = {
			label: "Quick Note",
			placeholder: "Start typing here...",
			onChange: () => {
				const body = rich.getMarkdown();
				richQuickNoteChanged(body);
				state.draft.body = body;
				renderQuickNote();
				clearTimeout(draftTimer);
				draftTimer = setTimeout(flushDraft, 250);
				if (host.scrollHeight > host.clientHeight + 1) expand();
			},
		};
		const typing = document.activeElement === quickNote;
		await rich.mount(state.draft.body, options);
		useRichQuickNote(rich, host, options);
		renderQuickNote();
		if (typing) rich.focus({ atEnd: true });
		host.addEventListener("focusout", flushDraft);
	};
	let started = false;
	const start = () => {
		if (started) return;
		started = true;
		upgrade().catch(() => (started = false));
	};
	quickNote.addEventListener("pointerenter", start, { once: true });
	quickNote.addEventListener("focus", start, { once: true });
	if ("requestIdleCallback" in window) requestIdleCallback(start, { timeout: 8000 });
	else setTimeout(start, 4000);
	$("#door-focus").addEventListener("click", expand);
	const save = $("#door-save");
	save.addEventListener("click", async () => {
		flushDraft();
		const saved = await saveQuickNote();
		if (!door.inert && document.activeElement === document.body) {
			const note = quickNote.hidden ? quickNote.nextElementSibling.querySelector(".ProseMirror") : quickNote;
			(saved && note ? note : save).focus({ preventScroll: true });
		}
	});
}

export function initDoor() {
	openDoor();
	initQuickNote();

	// The doorway's Search opens the same pop-up as the side panel's
	// Search (controllers/palette.js, loaded on the first point or tap).
	const doorSearch = $("#door-search");
	doorSearch.addEventListener("pointerenter", () => import("./palette.js"), { once: true });
	doorSearch.addEventListener("click", (e) => {
		e.stopPropagation();
		// Words already in Quick Note: they are searched in Cards, in a new tab on a
		// computer. The words stay in Quick Note as its draft, so a slip of the
		// finger on Search never loses a note being written.
		const q = quickNoteQuery(state.draft.body);
		if (!q) return void import("./palette.js").then((m) => m.openPalette());
		keepQuickDraft();
		if (!isDrawer()) openInNewTab("cards");
		void import("./search.js").then((m) => {
			m.showSearch(q);
			m.searchHistory(q);
		});
	});
	$("#tab-notepad").addEventListener("click", () => $("#editor-open").click());
	// Surprise Me's code comes down on its first press (the button breathes meanwhile).
	paintSurprise();
	// A new day while the app sat open: it glows again when the app comes back.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") paintSurprise();
	});
	$("#door-surprise").addEventListener("click", (e) => {
		const btn = e.currentTarget;
		markSurpriseOpened();
		btn.setAttribute("aria-busy", "true");
		import("./surprise.js").then(
			(m) => m.surprise(btn),
			() => {
				btn.removeAttribute("aria-busy");
				toast("Surprise Me needs the internet the first time");
			},
		);
	});
	// The eye in the bottom right corner: the background picture alone. A tap
	// anywhere on it (or Escape) brings home back.
	doorPeek.addEventListener("click", (e) => {
		e.stopPropagation();
		setPeek(!app.classList.contains("app--peek"));
	});
	door.addEventListener("click", () => setPeek(false));
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape") setPeek(false);
	});

	// The collection editor is only needed when the user opens it.
	$("#home-bg-row").addEventListener("click", () => {
		import("./home-backgrounds.js").then((m) => m.openBackgroundPicker()).catch((error) => {
			console.error("Could not open home backgrounds", error);
			toast("Could not open home backgrounds");
		});
	});
	$("#home-bg-file").addEventListener("change", (e) => {
		const input = e.currentTarget;
		const files = Array.from(input.files || []);
		input.value = "";
		if (!files.length) return;
		import("./home-backgrounds.js").then((m) => m.addBackgrounds(files)).catch((error) => {
			console.error("Could not add home backgrounds", error);
			toast("Could not add those backgrounds");
		});
	});
}
