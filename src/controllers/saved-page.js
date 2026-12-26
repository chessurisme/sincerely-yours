import { report } from "../models/problems.js";
import { saveNoteChange } from "../models/note-commands.js";
// Filling a Shopee or Lazada card in from the product page the user saved
// from their own browser (services/link-cards/saved-page.js).
import * as attFiles from "../services/attachments.js";
import { db } from "../models/db.js";
import { normalizeArticle } from "../models/note-schema.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { cardLink } from "../services/link-cards/links.js";
import { summarizeCard, withCodTag } from "../services/link-cards/summarize.js";
import { normalizeTags } from "../models/tags.js";
import { toast } from "../views/components/sheet.js";
import { reader } from "../views/reader/elements.js";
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
	// The page reader loads the first time a saved page is given, not with the app.
	const { cardFromSavedPage, SavedPageError } = await import("../services/link-cards/saved-page.js");
	try {
		card = await cardFromSavedPage(file, n.article.link || n.article.url);
	} catch (e) {
		report("A saved page could not be read", e, { level: "warn", part: "Import" });
		toast(e instanceof SavedPageError ? e.message : "That file couldn't be read");
		return;
	}
	// Sellers overdo their titles and descriptions: Gemini writes a plain
	// title, a summary and tags; "COD" in the seller's title becomes a tag.
	toast("Reading the page…");
	card = withCodTag(await summarizeCard(card), card.title);
	const cur = state.notes.find((x) => x.id === id);
	if (!cur || !cur.article) return;
	const now = new Date().toISOString();
	const article = normalizeArticle({ ...card, body: undefined, files: undefined, link: cur.article.link, fetchedAt: now }, cur.createdAt);
	if (!article) return toast("That card couldn't be kept");
	// A cover the user picked stays; the shop's new one is what "the site's cover" goes back to.
	if (cur.article.originalImage !== undefined) {
		article.originalImage = article.image;
		article.image = cur.article.image;
		if (cur.article.coverSource) article.coverSource = cur.article.coverSource;
	}
	// The options' pictures are kept as the note's files; the last saved page's go.
	const oldSlides = new Set((cur.article.slides || []).map((s) => s && s.fileId).filter(Boolean));
	const metas = [];
	for (const { id: fileId, file } of card.files || []) {
		const meta = await attFiles.describe(file, fileId);
		await db.putFile({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, blob: file });
		attFiles.rememberBlob(meta.id, file);
		metas.push(meta);
	}
	const attachments = [...(cur.attachments || []).filter((a) => !oldSlides.has(a.id)), ...metas];
	let updated = {
		...cur,
		// The card's own title and text change with it; ones the user wrote stay.
		title: !cur.title || cur.title === cur.article.title ? article.title : cur.title,
		body: card.body && (cardLink(cur.body) || !cur.body.trim()) ? card.body : cur.body,
		article,
		updatedAt: now,
	};
	// Tags Gemini (or the COD check) gave join the note's own.
	const tags = normalizeTags([...(cur.tags || []), ...(card.tags || [])]);
	if (tags.length) updated.tags = tags;
	if (attachments.length) updated.attachments = attachments;
	else delete updated.attachments;
	updated = await saveNoteChange(updated, { base: cur });
	markDirty({ now: true });
	renderThread({ keepScroll: true });
	if (session.note && session.note.id === id) {
		session.note = updated;
		import("../views/reader/content.js").then((m) => m.fillReader(updated));
	}
	toast("Card filled in from the saved page");
}

export function initSavedPage() {
	reader.addEventListener("click", (e) => {
		const btn = e.target.closest('[data-reader-action="saved-page"]');
		if (btn && session.note) chooseSavedPage(session.note);
	});
}
