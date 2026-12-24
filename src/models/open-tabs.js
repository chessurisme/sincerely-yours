// The tabs open now (their rules are models/tabs.js), kept on this device only.
// Held apart from what draws and moves them (controllers/strip.js), so the
// address and the Notepad can ask which tab is in focus.
import { activeTab, readTabs } from "./tabs.js";

const KEY = "sy-tabs";
/** Null until the first route is drawn. */
export let tabs = null;

export const focusedTab = () => tabs && activeTab(tabs);

/** Brings back the tabs from last time. */
export function loadTabs() {
	try {
		tabs = readTabs(JSON.parse(localStorage.getItem(KEY) || "null"));
	} catch (_) {
		tabs = readTabs(null);
	}
}

export function keepTabs(next) {
	tabs = next;
	try {
		localStorage.setItem(KEY, JSON.stringify(tabs));
	} catch (_) {
		/* private mode or full: the tabs only last this visit */
	}
}
