// Filling a Shopee or Lazada card in from the product page the user saved
// from their own browser (services/link-cards/saved-page.js).
import { db } from "../models/db.js";
import { normalizeArticle } from "../models/note-schema.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { cardLink } from "../services/link-cards/links.js";
import { cardFromSavedPage, SavedPageError } from "../services/link-cards/saved-page.js";
import { toast } from "../views/components/sheet.js";
import { reader } from "../views/reader/elements.js";
import { fillReader } from "../views/reader/content.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

function chooseSavedPage(n) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = ".mhtml,.mht,multipart/related,message/rfc822,application/x-mimearchive";
	input.addEventListener("change", async () => {
		const file = input.files[0];
		if (file) await fillFromSavedPage(n.id, file);
	});
	input.click();
}

async function fillFromSavedPage(id, file) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || !n.article) return;
	let card;
	try {
		card = await cardFromSavedPage(file, n.article.link || n.article.url);
	} catch (e) {
		toast(e instanceof SavedPageError ? e.message : "That file couldn't be read");
		return;
	}
	const cur = state.notes.find((x) => x.id === id);
	if (!cur || !cur.article) return;
	const now = new Date().toISOString();
	const article = normalizeArticle({ ...card, body: undefined, link: cur.article.link, fetchedAt: now }, cur.createdAt);
	if (!article) return toast("That card couldn't be kept");
	const updated = {
		...cur,
		// The card's own title and text change with it; ones the user wrote stay.
		title: !cur.title || cur.title === cur.article.title ? article.title : cur.title,
		body: card.body && (cardLink(cur.body) || !cur.body.trim()) ? card.body : cur.body,
		article,
		updatedAt: now,
	};
	state.notes = state.notes.map((x) => (x.id === id ? updated : x));
	await db.putNote(updated);
	markDirty({ now: true });
	renderThread({ keepScroll: true });
	if (session.note && session.note.id === id) {
		session.note = updated;
		fillReader(updated);
	}
	toast("Card filled in from the saved page");
}

export function initSavedPage() {
	reader.addEventListener("click", (e) => {
		const btn = e.target.closest('[data-reader-action="saved-page"]');
		if (btn && session.note) chooseSavedPage(session.note);
	});
}
