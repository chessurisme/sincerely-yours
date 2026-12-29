// The Notepad's own text size (models/editor-text-size.js), put on the Notepad
// alone so the rest of the app keeps its size. The toolbar's button and the
// phone's panel (views/editor/menus.js) read and set it through `textSize`.
import { EDITOR_TEXT_SIZES, editorTextSize, normalizeEditorTextSize, saveEditorTextSize } from "../../models/editor-text-size.js";

/** `root`: the Notepad. Returns { sizes, get, set } for the toolbar. */
export function createTextSize(root) {
	let size = editorTextSize();
	const apply = () => root.style.setProperty("--editor-scale", String(size / 100));
	apply();
	return {
		sizes: EDITOR_TEXT_SIZES,
		get: () => size,
		set(value) {
			size = normalizeEditorTextSize(value);
			apply();
			saveEditorTextSize(size);
		},
	};
}
