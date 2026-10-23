// Looking at a card's earlier versions, and restoring one.
import { db } from "../../models/db.js";
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { withVersion } from "../../models/versions.js";
import { dayKey } from "../../utils/dates.js";
import { clockTime, shortDate } from "../../utils/format.js";
import { toast } from "../../views/components/sheet.js";
import { $, $$ } from "../../views/dom.js";
import { fillReader, renderReaderContent } from "../../views/reader/content.js";
import { reader, readerEyebrow, readerOld, readerVersions } from "../../views/reader/elements.js";
import { hideHlBar } from "../../views/reader/highlight-bar.js";
import { closeVersions, openVersions } from "../../views/reader/versions.js";
import { markDirty } from "../sync.js";
import { leaveEditMode } from "./edit-mode.js";

function previewVersion(i) {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[i];
	if (!v) return;
	leaveEditMode();
	hideHlBar();
	session.preview = i;
	reader.dataset.preview = "";
	renderReaderContent(v.title, v.body, dayKey(new Date(v.savedAt)));
	$("#reader-old-when").textContent = `${shortDate(v.savedAt)}, ${clockTime(v.savedAt)}`;
	readerOld.hidden = false;
}

async function restoreVersion() {
	const n = currentReaderNote();
	const v = n && n.versions && n.versions[session.preview];
	if (!v) return;
	const now = new Date().toISOString();
	const updated = { ...n, title: v.title, body: v.body, versions: withVersion(n), editedAt: now, updatedAt: now };
	session.note = updated;
	session.edited = true;
	state.notes = state.notes.map((x) => (x.id === updated.id ? updated : x));
	await db.putNote(updated);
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
	$("#reader-old-current").addEventListener("click", () => fillReader(currentReaderNote()));
}
