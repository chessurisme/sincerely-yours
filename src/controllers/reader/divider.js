// Dragging the divider between the card and its notes (wide screens), and the
// notes drawer's header to set its height (narrow screens).
import { setNotesHeight, setNotesWidth } from "../../views/reader/divider.js";
import { reader, readerDivider, readerNotes, readerNotesToggle } from "../../views/reader/elements.js";
import { setNotesOpen } from "../../views/reader/notes-pane.js";

const DRAG_START = 6; // px the pointer travels before a press becomes a drag
const CLOSE_BELOW = 140; // dragged this low, the drawer folds away

function startDrawerDrag(e, handle) {
	if (e.button !== 0 || window.matchMedia("(min-width: 900px)").matches) return;
	// The header's own buttons (tabs, More, close) are left to work as buttons.
	if (handle !== readerNotesToggle && e.target.closest("button, a, [role='menu']")) return;
	const startY = e.clientY;
	const grab = startY - readerNotes.getBoundingClientRect().top;
	const before = reader.style.getPropertyValue("--notes-h");
	let dragging = false;
	let height = 0;
	handle.setPointerCapture(e.pointerId);
	const move = (ev) => {
		if (!dragging && Math.abs(ev.clientY - startY) < DRAG_START) return;
		if (!dragging) {
			dragging = true;
			readerNotes.classList.add("reader__notes--dragging");
			setNotesOpen(true, { focus: false });
		}
		height = window.innerHeight - (ev.clientY - grab);
		setNotesHeight(height);
	};
	const up = () => {
		handle.removeEventListener("pointermove", move);
		handle.removeEventListener("pointerup", up);
		handle.removeEventListener("pointercancel", up);
		if (!dragging) return;
		readerNotes.classList.remove("reader__notes--dragging");
		if (height < CLOSE_BELOW) {
			setNotesOpen(false);
			// Folded away, it opens next at the height it had.
			if (before) reader.style.setProperty("--notes-h", before);
			else reader.style.removeProperty("--notes-h");
		}
		// The press that ends a drag isn't a tap on the bar.
		const swallow = (ev) => ev.stopImmediatePropagation();
		readerNotesToggle.addEventListener("click", swallow, { capture: true, once: true });
		setTimeout(() => readerNotesToggle.removeEventListener("click", swallow, true), 50);
	};
	handle.addEventListener("pointermove", move);
	handle.addEventListener("pointerup", up);
	handle.addEventListener("pointercancel", up);
}

export function initReaderDivider() {
	const head = readerNotes.querySelector(".reader__notes-head");
	for (const handle of [readerNotesToggle, head]) handle.addEventListener("pointerdown", (e) => startDrawerDrag(e, handle));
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
