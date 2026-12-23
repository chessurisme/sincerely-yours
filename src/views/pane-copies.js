// Copies of what a pane was showing, left in its place when the one live
// reader (or the cards) moves to another pane. A copy is the same markup at
// the same scroll, so a switch between panes changes nothing on screen: no
// other layout, no picture loading again, no list that hides. Seen, not used:
// a click on it puts its pane in focus (controllers/strip.js).
import { currentReaderNote, readerPositions } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { shortName } from "../models/on-this-day.js";

export const readerCopies = new Map(); // tab id -> { noteId, updatedAt, el, restore }

// Styled by their id, which a copy can't keep: these take what they show with them.
const BY_ID = { "reader-space": ["marginRight"], "pane-lyrics": ["paddingTop"], "reader-show-details": ["display"] };
const REACHABLE = "a, button, input, textarea, select, summary, [tabindex], [contenteditable]";

/** A copy of `live` as it looks now, and `restore()` to put its scrolls back once it is on the page. */
export function copyOf(live) {
	const copy = live.cloneNode(true);
	const from = [live, ...live.querySelectorAll("*")];
	const to = [copy, ...copy.querySelectorAll("*")];
	const scrolls = [];
	from.forEach((el, i) => {
		const twin = to[i];
		if (el.scrollTop || el.scrollLeft) scrolls.push([twin, el.scrollTop, el.scrollLeft]);
		if (el instanceof SVGElement) return;
		for (const prop of BY_ID[el.id] || []) twin.style[prop] = getComputedStyle(el)[prop];
		for (const name of ["id", "for", "aria-labelledby", "aria-controls", "aria-describedby"]) twin.removeAttribute(name);
		if (el.tagName === "IMG") {
			// Already on screen: drawn with the copy, not a moment after it.
			twin.loading = "eager";
			twin.decoding = "sync";
		} else if (el.tagName === "CANVAS" && el.width && el.height) twin.getContext("2d")?.drawImage(el, 0, 0);
		else if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") twin.value = el.value;
	});
	return {
		el: copy,
		restore: () => {
			for (const [el, top, left] of scrolls) el.scrollTo({ top, left, behavior: "instant" });
		},
	};
}

/** Out of reach of the keyboard, though its words can still be picked and scrolled. */
function setAside(root) {
	root.querySelectorAll(REACHABLE).forEach((el) => {
		el.removeAttribute("contenteditable");
		el.tabIndex = -1;
	});
}

/**
 * Keeps what the reader shows for the tab it is leaving. A video playing in
 * its own frame can't be copied: that card is drawn to read (pane-card.js).
 */
export function copyReader(tabId) {
	const note = currentReaderNote();
	const live = document.getElementById("reader");
	readerCopies.delete(tabId);
	if (!note || !live.classList.contains("reader--open") || live.querySelector("iframe, video")) return;
	const { el, restore } = copyOf(live);
	el.classList.add("pane-reader");
	el.classList.toggle("pane-reader--narrow", document.documentElement.classList.contains("panes-narrow"));
	for (const name of ["role", "aria-modal", "aria-hidden"]) el.removeAttribute(name);
	setAside(el);
	const box = document.createElement("div");
	box.className = "pane-copy";
	box.append(el);
	const viewer = document.getElementById("viewer");
	let restoreViewer = null;
	if (!viewer.hidden) {
		const open = copyOf(viewer);
		open.el.classList.add("pane-viewer");
		for (const name of ["role", "aria-modal"]) open.el.removeAttribute(name);
		setAside(open.el);
		box.append(open.el);
		restoreViewer = open.restore;
	}
	readerCopies.set(tabId, { noteId: note.id, updatedAt: note.updatedAt, el: box, restore: () => (restore(), restoreViewer?.()) });
}

/** The copy left for this tab, while its card is still as it was. */
export function readerCopy(tabId, note) {
	const copy = readerCopies.get(tabId);
	return copy && note && copy.noteId === note.id && copy.updatedAt === note.updatedAt ? copy : null;
}

/** Names in a copy's list of nested cards follow the cards: one can be renamed in the pane beside it. */
export function refreshCopyNames(copy) {
	for (const row of copy.el.querySelectorAll("[data-child-id]")) {
		const child = state.notes.find((n) => n.id === row.dataset.childId);
		const name = row.querySelector(".child-cards__name");
		if (!child) row.remove();
		else if (name) name.textContent = shortName(child);
	}
}

/** The place a copy was scrolled to, taken by the reader when its tab comes back. */
export function keepCopyScroll(tabId) {
	const position = readerPositions.get(tabId);
	const doc = readerCopies.get(tabId)?.el.querySelector(".reader__doc");
	if (position && doc?.isConnected) Object.assign(position, { top: doc.scrollTop, left: doc.scrollLeft });
}

// ---- The switch itself -----------------------------------------------------
// The pane coming into focus keeps its copy on top until the reader under it
// has its pictures ready: the reader's own would be blank for a moment.

const held = new Set();

/** Keeps `pane` over the reader for now. */
export function holdPane(pane) {
	delete pane.dataset.paneId;
	pane.classList.add("pane--held");
	pane.inert = true;
	held.add(pane);
}

/** Lets the held panes go once the live pictures can be drawn (at most 0.4 s). */
export async function releaseHeld() {
	const going = [...held];
	if (!going.length) return;
	const waiting = [...document.querySelectorAll("#reader img, #viewer:not([hidden]) img")].filter((img) => img.getAttribute("src") && img.checkVisibility?.({ visibilityProperty: true }));
	if (waiting.length) {
		// Drawn with the frame that shows them: decoded alone, they could still come one frame late.
		waiting.forEach((img) => {
			img.loading = "eager";
			img.decoding = "sync";
		});
		await Promise.race([Promise.allSettled(waiting.map((img) => img.decode())), new Promise((done) => setTimeout(done, 400))]);
	}
	await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	for (const pane of going) {
		held.delete(pane);
		pane.remove();
	}
}
