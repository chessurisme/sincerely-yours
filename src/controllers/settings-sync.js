// Settings that came in from another device (models/synced-settings.js, by
// way of models/merge.js) are put to use straight away: the theme, text
// size and columns change on screen, reminders and feelings are read again,
// and the callout picker forgets its presets so it reads the new ones. The
// Canvas listens for its own (controllers/canvas/canvas.js), and pages that
// read a setting each time they open (AI history, PDF places) need nothing.
import { noted } from "../models/problems.js";
import { db } from "../models/db.js";
import { normalizeTextSize } from "../models/display.js";
import { forgetPresets } from "../models/callout-presets.js";
import * as rem from "../models/reminders.js";
import { state } from "../models/state.js";
import { loadFeelings } from "../services/feelings.js";
import { setAvatar } from "../views/avatar.js";
import { applyFootnotesHidden } from "../views/footnotes-fold.js";
import { applyBlocks, applyTextSize, applyTheme, renderBlockOptions, renderDatesToggle, renderTextSizeOptions, renderThemeOptions } from "../views/settings/display.js";
import { renderThread } from "../views/thread/thread.js";
import { applyDoor } from "../views/door.js";

/**
 * The app's look and what it shows, from the stored settings, into `state`.
 * `setting(key, fallback)` reads one. Used at start (controllers/app.js)
 * and when settings sync in.
 */
export function readDisplaySettings(setting) {
	state.avatar = setting("avatar", "");
	state.theme = setting("theme", "system");
	state.textSize = normalizeTextSize(setting("textSize", "1"));
	state.showDates = setting("showDates", true);
	state.boardHidden = setting("boardHidden", false) === true;
	// Pins start hidden; the eye beside them shows them.
	state.pinsHidden = setting("pinsHidden", true) !== false;
	state.readerNotesHidden = setting("readerNotesHidden", false);
	state.transcriptHidden = setting("transcriptHidden", false) === true;
	state.footnotesHidden = setting("footnotesHidden", false) === true;
	state.transcriptParagraphs = setting("transcriptParagraphs", true) !== false;
	state.transcriptTimes = setting("transcriptTimes", true) !== false;
	state.wrap = setting("wrap", false);
	state.homeScroll = setting("homeScroll", true) !== false;
	const photo = setting("homeBackground", "");
	state.homeBackground = typeof photo === "string" && photo.startsWith("data:image/") ? photo : "";
	const backgrounds = setting("homeBackgrounds", []);
	state.homeBackgrounds = Array.isArray(backgrounds) ? backgrounds : [];
	if (!state.homeBackgrounds.some((item) => item.id === state.homeBackgroundId)) {
		state.homeBackgroundId = state.homeBackgrounds[0]?.id || "";
		state.homeBackgroundUrl = "";
	}
	const columns = setting("columns", 3);
	state.columns = [3, 4, 5].includes(columns) ? columns : 3;
	state.phoneColumns = setting("phoneColumns", 1) === 2 ? 2 : 1;
	const sort = setting("shelfSort", "newest");
	state.shelfSort = ["newest", "name", "recent"].includes(sort) ? sort : "newest";
}

/** Puts the look in `state` on screen. */
export function applyDisplay() {
	applyFootnotesHidden();
	applyTheme();
	applyTextSize();
	applyBlocks();
	setAvatar();
	applyDoor();
}

const DISPLAY = new Set(["avatar", "theme", "textSize", "showDates", "boardHidden", "pinsHidden", "readerNotesHidden", "transcriptHidden", "footnotesHidden", "transcriptParagraphs", "transcriptTimes", "wrap", "columns", "phoneColumns", "shelfSort", "homeScroll", "homeBackground", "homeBackgrounds"]);

async function onSynced(keys) {
	if (keys.some((k) => DISPLAY.has(k))) {
		const settings = await db.allSettings();
		readDisplaySettings((key, fallback) => (settings.has(key) ? settings.get(key) : fallback));
		applyDisplay();
		// The Display page, if it's open, shows the new choices.
		renderThemeOptions();
		renderTextSizeOptions();
		renderDatesToggle();
		renderBlockOptions();
		renderThread({ keepScroll: true });
	}
	if (keys.includes("homeBackgrounds")) {
		import("./home-backgrounds.js").then((m) => m.refreshBackground()).catch(noted("The Home background from another device could not be shown", { part: "Home background" }));
	}
	if (keys.includes("reminders")) await rem.loadReminders();
	if (keys.includes("feelings")) await loadFeelings();
	if (keys.includes("calloutPresets")) forgetPresets();
	if (keys.includes("indexDismissed")) state.indexDismissed = (await db.getSetting("indexDismissed", {})) || {};
}

export function initSettingsSync() {
	window.addEventListener("sy-settings-synced", (e) => onSynced(e.detail || []).catch(noted("Settings from another device could not be put to use", { level: "error", part: "Settings" })));
}
