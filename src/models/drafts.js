// Drafts: the note being written (state.draft) is kept on this device, so
// closing the app doesn't lose it, and up to MAX_DRAFTS more can be put aside
// to come back to (state.drafts: { id, title, body, savedAt }, newest first).
// Drafts stay on this device; they aren't backed up.
import { db, uid } from "./db.js";
import { state } from "./state.js";

export const MAX_DRAFTS = 10;

const hasText = (d) => !!(d && ((d.title || "").trim() || (d.body || "").trim()));

/** Keeps the current draft's words (its files are kept on their own, as draftFiles). */
export function saveCurrentDraft() {
	const { title, body } = state.draft;
	return db.setSetting("draft", hasText(state.draft) ? { title, body } : null);
}

/** Reads both back at start, from the settings already loaded. */
export function loadDrafts(setting) {
	const cur = setting("draft", null);
	if (cur && typeof cur === "object") {
		state.draft.title = typeof cur.title === "string" ? cur.title : "";
		state.draft.body = typeof cur.body === "string" ? cur.body : "";
	}
	const list = setting("drafts", []);
	state.drafts = (Array.isArray(list) ? list : [])
		.filter((d) => d && typeof d.id === "string" && hasText(d))
		.map((d) => ({ id: d.id, title: String(d.title || ""), body: String(d.body || ""), savedAt: typeof d.savedAt === "string" ? d.savedAt : new Date().toISOString() }))
		.slice(0, MAX_DRAFTS);
}

/**
 * Puts the current draft aside (when it has words and no files) and starts a
 * clean one. False when there's nothing to put aside, or no room.
 */
export async function putDraftAside() {
	if (!hasText(state.draft) || state.draft.files.length) return false;
	if (state.drafts.length >= MAX_DRAFTS) return false;
	const drafts = [{ id: uid(), title: state.draft.title, body: state.draft.body, savedAt: new Date().toISOString() }, ...state.drafts];
	await db.commit({ settings: [["drafts", drafts], ["draft", null], ["draftFiles", []]] });
	state.drafts = drafts; state.draft = { title: "", body: "", files: [] };
	return true;
}

/** Makes a put-aside draft the current one; the current one (if any) takes its place in the list. */
export async function switchToDraft(id) {
	const pick = state.drafts.find((d) => d.id === id);
	if (!pick) return false;
	const rest = state.drafts.filter((d) => d.id !== id);
	const keep = hasText(state.draft) && !state.draft.files.length ? [{ id: uid(), title: state.draft.title, body: state.draft.body, savedAt: new Date().toISOString() }] : [];
	if (hasText(state.draft) && state.draft.files.length) return false; // a draft with files can't be put aside yet
	const drafts = [...keep, ...rest], draft = { title: pick.title, body: pick.body, files: [] };
	await db.commit({ settings: [["drafts", drafts], ["draft", { title: draft.title, body: draft.body }], ["draftFiles", []]] });
	state.drafts = drafts; state.draft = draft;
	return true;
}

export async function deleteDraft(id) {
	const drafts = state.drafts.filter((d) => d.id !== id);
	await db.setSetting("drafts", drafts);
	state.drafts = drafts;
}

/** A draft's name in a list: its title, or its first line. */
export function draftName(d) {
	const first = (d.title || "").trim() || (d.body || "").split("\n").map((l) => l.replace(/^[#>*\-\s\d.]+|\[[ xX]\]\s*/g, "").trim()).find(Boolean) || "Untitled";
	return first.length > 60 ? `${first.slice(0, 59)}…` : first;
}
