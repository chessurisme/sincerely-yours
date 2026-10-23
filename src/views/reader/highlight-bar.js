// Highlights.
//
// In read mode, selecting text in the card brings up a small toolbar: six
// highlight colours, comment (quotes the passage into your note, ready to
// write under it), extract (a new card of its own) and copy. Tapping a
// highlight brings it back, to recolour, comment on, copy or remove it.
import { HIGHLIGHT_COLORS } from "../../models/highlights.js";
import { currentReaderNote, readerHighlights, session } from "../../models/reader-session.js";
import { singleWord } from "../../services/dictionary.js";
import { parsePaletteNote } from "../../utils/palette.js";
import { $$ } from "../dom.js";
import { bookAIcon, bookmarkIcon, copyIcon, filePlusIcon, messageSquareIcon, trashIcon } from "../icons/lucide.js";
import { coarsePointer } from "../media-queries.js";
import { readerBody, readerDoc } from "./elements.js";

export const hlBar = document.createElement("div");
export let hlTarget = null; // { range } for a selection, { id } for a highlight
let hlFrame = 0;

function hlButton(html, label, action, extra = "") {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `pm-menu__btn ${extra}`.trim();
	b.innerHTML = html;
	b.title = label;
	b.setAttribute("aria-label", label);
	b.dataset.hlAction = action;
	return b;
}

/** The selection, when it's text of the card being read (not edited, not an old version). */
export function readerSelection() {
	const sel = getSelection();
	if (!sel.rangeCount || sel.isCollapsed || !session.note || session.mode !== "read" || session.preview >= 0) return null;
	const range = sel.getRangeAt(0);
	if (!readerBody.contains(range.commonAncestorContainer) || !sel.toString().trim()) return null;
	if (parsePaletteNote(currentReaderNote().body)) return null;
	return range;
}

function hlRect() {
	if (!hlTarget) return null;
	if (hlTarget.range) return hlTarget.range.getBoundingClientRect();
	const marks = $$(`mark[data-hl="${CSS.escape(hlTarget.id)}"]`, readerBody);
	if (!marks.length) return null;
	const first = marks[0].getBoundingClientRect();
	const last = marks[marks.length - 1].getBoundingClientRect();
	return { top: first.top, bottom: last.bottom, left: Math.min(first.left, last.left), right: Math.max(first.right, last.right) };
}

/** Above the text, or below it on touch screens (out of the way of the system's own menu). */
function placeHlBar() {
	hlFrame = 0;
	const rect = hlRect();
	const doc = readerDoc.getBoundingClientRect();
	if (!rect || rect.bottom < doc.top || rect.top > doc.bottom) {
		hlBar.style.visibility = "hidden";
		return;
	}
	hlBar.style.visibility = "";
	const { width, height } = hlBar.getBoundingClientRect();
	const vw = document.documentElement.clientWidth;
	const x = (rect.left + rect.right) / 2;
	const left = Math.min(Math.max(8, x - width / 2), vw - width - 8);
	const above = rect.top - height - 8;
	const below = coarsePointer.matches || above < doc.top + 8;
	hlBar.style.left = `${Math.round(left)}px`;
	hlBar.style.top = `${Math.round(below ? rect.bottom + 8 : above)}px`;
}

export function showHlBar(target) {
	hlTarget = target;
	const h = target.id && readerHighlights().find((x) => x.id === target.id);
	if (target.id && !h) return hideHlBar();
	hlBar.classList.toggle("hl-bar--existing", !!h);
	hlBar.querySelector(".hl-bar__define").hidden = !singleWord(hlText());
	$$(".hl-bar__color", hlBar).forEach((b) => b.setAttribute("aria-pressed", String(!!h && b.dataset.color === h.color)));
	hlBar.hidden = false;
	placeHlBar();
}

export function hideHlBar() {
	hlBar.hidden = true;
	hlTarget = null;
}

export const hlText = () => {
	if (!hlTarget) return "";
	if (hlTarget.range) return hlTarget.range.toString().trim();
	const h = readerHighlights().find((x) => x.id === hlTarget.id);
	return h ? h.text : "";
};

export function initReaderHighlightBar() {
	hlBar.className = "pm-menu hl-bar";
	hlBar.setAttribute("role", "toolbar");
	hlBar.setAttribute("aria-label", "Highlight");
	hlBar.hidden = true;
	document.body.append(hlBar);

	hlBar.append(
		...HIGHLIGHT_COLORS.map((c) => {
			const b = hlButton(`<span class="hl-bar__dot hl--${c}"></span>`, `Highlight ${c}`, "color", "hl-bar__color");
			b.dataset.color = c;
			return b;
		}),
		Object.assign(document.createElement("span"), { className: "hl-bar__sep" }),
		hlButton(messageSquareIcon, "Comment", "comment"),
		hlButton(bookmarkIcon, "Bookmark", "bookmark"),
		hlButton(bookAIcon, "Define", "define", "hl-bar__define"),
		hlButton(filePlusIcon, "Extract to a new note", "extract"),
		hlButton(copyIcon, "Copy", "copy"),
		hlButton(trashIcon, "Remove highlight", "remove", "hl-bar__remove"),
	);
	readerDoc.addEventListener(
		"scroll",
		() => {
			if (!hlBar.hidden && !hlFrame) hlFrame = requestAnimationFrame(placeHlBar);
		},
		{ passive: true },
	);
	window.addEventListener("resize", () => !hlBar.hidden && placeHlBar());
}
