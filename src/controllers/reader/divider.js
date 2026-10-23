// Dragging the divider between the card and its notes (wide screens).
import { setNotesWidth } from "../../views/reader/divider.js";
import { reader, readerDivider, readerNotes } from "../../views/reader/elements.js";

export function initReaderDivider() {
	readerDivider.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		readerDivider.setPointerCapture(e.pointerId);
		reader.classList.add("reader--resizing");
		const right = reader.getBoundingClientRect().right;
		const move = (ev) => setNotesWidth(right - ev.clientX);
		const up = () => {
			reader.classList.remove("reader--resizing");
			readerDivider.removeEventListener("pointermove", move);
			readerDivider.removeEventListener("pointerup", up);
			readerDivider.removeEventListener("pointercancel", up);
		};
		readerDivider.addEventListener("pointermove", move);
		readerDivider.addEventListener("pointerup", up);
		readerDivider.addEventListener("pointercancel", up);
	});
	readerDivider.addEventListener("dblclick", () => reader.style.removeProperty("--notes-w"));
	readerDivider.addEventListener("keydown", (e) => {
		const now = readerNotes.getBoundingClientRect().width;
		if (e.key === "ArrowLeft") setNotesWidth(now + 24);
		else if (e.key === "ArrowRight") setNotesWidth(now - 24);
		else if (e.key === "Home") reader.style.removeProperty("--notes-w");
		else return;
		e.preventDefault();
	});
}
