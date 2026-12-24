// Copy, cut, paste, and what is dropped on the board.
import { boundsOf } from "../../models/canvas-boxes.js";
import { withHeld } from "../../models/canvas-groups.js";
import { elementCode, parseCode } from "../../models/canvas-code.js";
import { cv } from "../../models/canvas-session.js";
import { copiedItem, pasteSource } from "../../models/copied.js";
import { state } from "../../models/state.js";
import { isSheetOpen, toast } from "../../views/components/sheet.js";
import { dom, els, selectedEls, toBoard } from "./core.js";
import { deleteSelected } from "./toolbar.js";
import { fitTexts, labelWidth, loadLangs } from "./code.js";
import { addComponent } from "./components.js";
import { typing } from "./keys.js";
import { addCard, addPictures, addText, middle, pasteEls } from "./place.js";

let clip = null; // { els, code, pastes, at } what Ctrl+C took

const clipCode = (list) => list.map(elementCode).join("\n");

export function copySelection() {
	const sel = selectedEls();
	if (!sel.length) return false;
	// A copied frame takes what is inside it.
	const list = withHeld(els(), sel);
	clip = { els: JSON.parse(JSON.stringify(list)), code: clipCode(list), pastes: 0, at: Date.now() };
	return true;
}

/** What a paste would put down now: this canvas's copied elements, or a card copied elsewhere. */
export const pasteNow = () => pasteSource({ clip, item: copiedItem(), notes: state.notes });

/** Pastes the last copy with its middle at a board point. Returns false when there's nothing to paste. */
export function pasteAt(at) {
	const src = pasteNow();
	if (!src) return false;
	if (src.kind === "card") addCard(src.id, at);
	else pasteEls(clip.els, at);
	return true;
}

function onCopy(e, cut) {
	if (!cv.active || typing(e.target) || isSheetOpen()) return;
	if (!copySelection()) return;
	e.preventDefault();
	// The copy is also code, so it pastes into any text (and back into a canvas).
	e.clipboardData.setData("text/plain", clip.code);
	if (cut) deleteSelected();
}

async function onPaste(e) {
	if (!cv.active || typing(e.target) || isSheetOpen()) return;
	const data = e.clipboardData;
	if (!data) return;
	const files = [...(data.files || [])].filter((f) => f.type.startsWith("image/"));
	const text = data.getData("text/plain");
	e.preventDefault();
	if (files.length) return addPictures(files);
	// A card copied from Cards (its words are on the clipboard).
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
	if (!cv.active) return;
	e.preventDefault();
	dom.root.classList.remove("is-drop");
	const at = toBoard(e.clientX, e.clientY);
	const dt = e.dataTransfer;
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

/** Hears copy, cut and paste, and what is dropped on the board. */
export function initClipboard() {
	// Drag and drop onto the board.
	dom.root.addEventListener("dragover", (e) => {
		if (!cv.active) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
		dom.root.classList.add("is-drop");
	});
	dom.root.addEventListener("dragleave", (e) => {
		if (!dom.root.contains(e.relatedTarget)) dom.root.classList.remove("is-drop");
	});
	dom.root.addEventListener("drop", onDrop);

	document.addEventListener("copy", (e) => onCopy(e, false));
	document.addEventListener("cut", (e) => onCopy(e, true));
	document.addEventListener("paste", onPaste);
}
