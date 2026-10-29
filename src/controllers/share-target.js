// Shared into the app (the manifest's share_target; sw.js stores what came
// in): saved straight away as a note of its own.
import * as att from "../models/attachments.js";
import { db, uid } from "../models/db.js";
import { bumpNote, findDuplicate } from "../models/duplicates.js";
import { gcFiles } from "../models/file-cleanup.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { isEmptyMarkdown, trimMarkdown } from "../utils/markdown.js";
import { toast } from "../views/components/sheet.js";
import { lockWall } from "../views/elements.js";
import { renderThread } from "../views/thread/thread.js";
import { showKept } from "./kept.js";
import { titlePicture } from "../services/link-cards/summarize.js";
import { resolveArticle } from "./link-cards.js";
import { markDirty } from "./sync.js";

let sharedSaving = null;

// What apps put in the title when they have nothing to say ("Take a look! 📌"
// from Pinterest): not a title for the card.
const STOCK_TITLE = /^(?:take a look|check (?:this|it) out|look at this|look what i found|see this|have a look|shared? (?:from|via|with) .{0,40}|sent from .{0,40}|image|photo|picture|screenshot|untitled|img[_-]?\d*)$/i;

/** The title an app shared, or "" when it's only a stock line (emoji and trailing marks aside). */
function realTitle(t) {
	const bare = (t || "")
		.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
		.replace(/[\s!.:…-]+$/u, "")
		.trim();
	return !bare || STOCK_TITLE.test(bare) ? "" : t.trim();
}

/** Save what another app shared straight away, as a new note of its own. */
export function saveSharedNote() {
	// One at a time: a second call (the page shown again) waits for the first.
	if (!sharedSaving) sharedSaving = saveSharedOnce().finally(() => (sharedSaving = null));
	return sharedSaving;
}

async function saveSharedOnce() {
	const sharedParam = new URLSearchParams(location.search).get("shared");
	if (sharedParam !== null) history.replaceState(null, "", location.pathname + location.hash);
	// Too big for the server to pass on (only when the service worker wasn't there to take it).
	if (sharedParam === "too-big") toast("That was too big to share in. Open the app once, then share it again", 4000);
	const shared = await db.getSetting("sharedDraft", null).catch(() => null);
	if (!shared) return;
	try {
		await saveShared(shared);
	} catch (_) {
		toast("Could not save what was shared");
	}
	// Cleared even when saving failed, so a bad share isn't retried (and
	// merged into the next one) on every open.
	await db.setSetting("sharedDraft", null);
	// A share that bumped a card already saved leaves its copies behind.
	gcFiles().catch(() => {});
}

async function saveShared(shared) {
	const metas = [];
	for (const f of shared.files || []) {
		const blob = await att.blobFor(f.id).catch(() => null);
		if (!blob) continue;
		// A picture shared from a website often comes as "application/octet-stream":
		// find what it really is, and keep it as that.
		const file = await att.withRealType(new File([blob], f.name || "Shared file", { type: f.type || blob.type || "" }));
		if (file.type !== (f.type || blob.type || "")) await db.putFile({ id: f.id, name: file.name, type: file.type, size: file.size, blob: file }).catch(() => {});
		// A file the browser can't measure is still kept, as a plain file.
		metas.push(await att.describe(file, f.id).catch(() => ({ id: f.id, name: file.name, type: file.type, size: file.size, kind: "file" })));
	}
	let title = realTitle(shared.title);
	let text = (shared.text || "").trim();
	// Pinterest's whole text can be its stock line: nothing to keep.
	if (!realTitle(text) && !/https?:\/\//.test(text)) text = "";
	// Apps often share "Some headline https://link" as one piece of text. The
	// link alone becomes the note (so a YouTube or Wikipedia link turns into
	// its card) and the words before it its title.
	const split = /^([^\n]{1,200}?)[\s:–—-]*\n*\s*(https?:\/\/\S+)$/.exec(text);
	if (split && !/https?:\/\//.test(split[1])) {
		if (!title) title = realTitle(split[1].replace(/^["“]|["”]$/g, ""));
		text = split[2];
	}
	if (title && title === text) title = "";
	const body = trimMarkdown(text);
	if (metas.length || !isEmptyMarkdown(body)) {
		const now = new Date();
		const twin = findDuplicate(state.notes, { title, body: isEmptyMarkdown(body) ? "" : body, attachments: metas });
		if (twin) {
			// Already a card: bump that one to the top, and let go of the copies.
			const bumped = bumpNote(twin, now);
			await db.putNote(bumped);
			state.notes = state.notes.map((n) => (n.id === bumped.id ? bumped : n));
			renderThread();
			markDirty({ now: true });
			if (!lockWall.hidden) toast("Already saved, so it moved to the top");
			else showKept(bumped.id);
			return;
		}
		const note = {
			id: uid(),
			title,
			body: isEmptyMarkdown(body) ? "" : body,
			createdAt: now.toISOString(),
			updatedAt: now.toISOString(),
			dayKey: dayKey(now),
		};
		if (metas.length) note.attachments = metas;
		// The note owns the files before the share lets go of them.
		await db.putNote(note);
		state.notes.unshift(note);
		renderThread();
		markDirty({ now: true });
		resolveArticle(note.id);
		// A picture shared with no title of its own gets one from what it shows.
		const picture = metas.length === 1 && metas[0].kind === "image" ? metas[0] : null;
		if (!title && picture && isEmptyMarkdown(note.body)) nameSharedPicture(note.id, picture.id);
		// A locked app says only that it's saved; the full screen waits for no one.
		if (!lockWall.hidden) toast(metas.length ? `Saved ${metas.length} shared file${metas.length === 1 ? "" : "s"}` : "Saved");
		else showKept(note.id);
	}
}

/** Gives a shared picture's card the title Gemini sees in it, unless it got one meanwhile. */
async function nameSharedPicture(noteId, fileId) {
	const blob = await att.blobFor(fileId).catch(() => null);
	const title = blob ? await titlePicture(blob) : "";
	const cur = title && state.notes.find((n) => n.id === noteId);
	if (!cur || cur.title) return;
	const updated = { ...cur, title, updatedAt: new Date().toISOString() };
	await db.putNote(updated);
	state.notes = state.notes.map((n) => (n.id === noteId ? updated : n));
	renderThread({ keepScroll: true });
	markDirty();
}
