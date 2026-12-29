import { saveNoteChange } from "../../models/note-commands.js";
// Looking at a card's earlier versions, and restoring one.
import { currentReaderNote, session } from "../../models/reader-session.js";
import { withVersion } from "../../models/versions.js";
import { numberedPictures, wholeBody } from "../../models/version-pictures.js";
import { dayKey } from "../../utils/dates.js";
import { diffWords } from "../../utils/word-diff.js";
import { clockTime, shortDate } from "../../utils/format.js";
import { toast } from "../../views/components/sheet.js";
import { $, $$ } from "../../views/dom.js";
import { fillReader, renderReaderContent } from "../../views/reader/content.js";
import { reader, readerEyebrow, readerOld, readerVersions } from "../../views/reader/elements.js";
import { hideHlBar } from "../../views/reader/highlight-bar.js";
import { closeVersions, openVersions } from "../../views/reader/versions.js";
import { markDirty } from "../sync.js";

function previewVersion(i) {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[i];
	if (!v) return;
	hideHlBar();
	session.preview = i;
	reader.dataset.preview = "";
	renderReaderContent(v.title, wholeBody(n, v), dayKey(new Date(v.savedAt)));
	showingDiff = false;
	$("#reader-old-diff").setAttribute("aria-pressed", "false");
	$("#reader-old-diff").textContent = "Show changes";
	$("#reader-old-when").textContent = `${shortDate(v.savedAt)}, ${clockTime(v.savedAt)}`;
	readerOld.hidden = false;
}

let showingDiff = false;

/**
 * The version on view against the card as it is now: words taken out since
 * in red and struck through, words added since in green. Plain text, so
 * every change shows, formatting marks too. Tapped again, back to the version.
 */
function toggleDiff() {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[session.preview];
	if (!v) return;
	showingDiff = !showingDiff;
	const btn = $("#reader-old-diff");
	btn.setAttribute("aria-pressed", String(showingDiff));
	btn.textContent = showingDiff ? "Hide changes" : "Show changes";
	if (!showingDiff) {
		renderReaderContent(v.title, wholeBody(n, v), dayKey(new Date(v.savedAt)));
		return;
	}
	const box = document.createElement("div");
	box.className = "version-diff";
	const parts = diffWords(...numberedPictures(v.body, n.body));
	if (parts.every((p) => p.type === "same")) {
		box.textContent = "The text is the same as now.";
		box.classList.add("version-diff--same");
	} else {
		for (const p of parts) {
			const el = document.createElement(p.type === "add" ? "ins" : p.type === "del" ? "del" : "span");
			el.textContent = p.text;
			box.append(el);
		}
	}
	$("#reader-body").replaceChildren(box);
}

async function restoreVersion() {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[session.preview];
	if (!v) return;
	const now = new Date().toISOString();
	const body = wholeBody(n, v);
	let updated = { ...n, title: v.title, body, versions: withVersion(n, body), editedAt: now, updatedAt: now };
	updated = await saveNoteChange(updated, { base: n });
	session.note = updated;
	session.edited = true;
	markDirty({ now: true });
	fillReader(updated);
	toast("Version restored");
}

export function initReaderVersions() {
	readerEyebrow.addEventListener("click", () => {
		if (readerVersions.hidden) openVersions();
		else closeVersions();
	});
	readerVersions.addEventListener("click", (e) => {
		const item = e.target.closest("[data-index]");
		if (!item) return;
		const i = Number(item.dataset.index);
		closeVersions({ refocus: true });
		if (i < 0) fillReader(currentReaderNote());
		else previewVersion(i);
	});
	readerVersions.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		const items = $$(".versions__item", readerVersions);
		const at = items.indexOf(document.activeElement);
		const next = items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
		next.focus();
	});
	document.addEventListener("pointerdown", (e) => {
		if (!readerVersions.hidden && !e.target.closest(".reader__when")) closeVersions();
	});
	$("#reader-old-restore").addEventListener("click", restoreVersion);
	$("#reader-old-diff").addEventListener("click", toggleDiff);
	$("#reader-old-current").addEventListener("click", () => fillReader(currentReaderNote()));
}
