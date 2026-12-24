import { saveNoteChange } from "../../models/note-commands.js";
// Adding, removing and following bookmarks in the reader.
import { uid } from "../../models/db.js";
import { currentReaderNote, readerBookmarks, session } from "../../models/reader-session.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $$ } from "../../views/dom.js";
import { closeBookmarks } from "../../views/reader/bar-lists.js";
import { openBookmarks, showBookmark } from "../../views/reader/bookmarks.js";
import { renderReaderBody } from "../../views/reader/content.js";
import { readerBookmarkList, readerBookmarksBtn, readerBookmarksPanel } from "../../views/reader/elements.js";
import { anchorFor } from "../../views/reader/passages.js";
import { markDirty } from "../sync.js";

async function saveBookmarks(list) {
	const base = currentReaderNote();
	if (!base) return;
	let updated = { ...base, updatedAt: new Date().toISOString() };
	if (list.length) updated.bookmarks = list;
	else delete updated.bookmarks;
	updated = await saveNoteChange(updated, { base: base });
	session.note = updated;
	renderReaderBody(updated);
	markDirty();
}

/** Bookmarks the passage, or takes the bookmark off if it already has one. */
export async function toggleBookmark(range) {
	const anchor = anchorFor(range);
	if (!anchor) return;
	const list = readerBookmarks();
	const same = list.find((b) => b.quote === anchor.quote && b.prefix === anchor.prefix);
	if (same) {
		await saveBookmarks(list.filter((b) => b !== same));
		toast("Bookmark removed");
		return;
	}
	await saveBookmarks([...list, { id: uid(), ...anchor, createdAt: new Date().toISOString() }]);
	toast("Bookmarked");
}

export function confirmRemoveBookmark(id) {
	const b = readerBookmarks().find((x) => x.id === id);
	if (!b) return;
	showSheet({
		title: "Bookmark",
		text: `“${b.quote.length > 120 ? `${b.quote.slice(0, 120).trim()}…` : b.quote}”`,
		actions: [
			{
				label: "Remove bookmark",
				style: "dark",
				onClick: async () => {
					await saveBookmarks(readerBookmarks().filter((x) => x.id !== id));
					toast("Bookmark removed");
				},
			},
			{ label: "Keep", style: "outline" },
		],
	});
}

export function initReaderBookmarks() {
	readerBookmarksBtn.addEventListener("click", () => (readerBookmarksPanel.hidden ? openBookmarks() : closeBookmarks()));
	readerBookmarkList.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-bookmark]");
		if (!btn) return;
		closeBookmarks();
		showBookmark(btn.dataset.bookmark);
	});
	readerBookmarkList.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		const items = $$("button:not(:disabled)", readerBookmarkList);
		if (!items.length) return;
		const at = items.indexOf(document.activeElement);
		items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
	});
	document.addEventListener("pointerdown", (e) => {
		if (!readerBookmarksPanel.hidden && !e.target.closest("#reader-bookmarks, #reader-bookmarks-btn")) closeBookmarks();
	});
}
