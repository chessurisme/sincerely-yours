// How big the words are in the Notepad only, on top of Display > Text Size.
// Kept on this device: a phone and a computer want different sizes.
import { report } from "./problems.js";

const KEY = "sy-editor-text-size";

/** Percents of the app's own text size. */
export const EDITOR_TEXT_SIZES = [85, 100, 120, 140, 170, 200];

export function normalizeEditorTextSize(value) {
	const size = Number(value);
	return EDITOR_TEXT_SIZES.includes(size) ? size : 100;
}

export function editorTextSize() {
	try {
		return normalizeEditorTextSize(localStorage.getItem(KEY));
	} catch (_) {
		return 100; // storage blocked: the normal size
	}
}

export function saveEditorTextSize(value) {
	try {
		localStorage.setItem(KEY, String(normalizeEditorTextSize(value)));
	} catch (e) {
		report("The Notepad's text size could not be kept for next time", e, { level: "warn", part: "Settings" });
	}
}
