// A card's earlier versions, kept when an edit changes it.
import { activityAt } from "./note.js";
import { packVersions } from "./version-pictures.js";

export const MAX_VERSIONS = 20;

/**
 * The card's earlier text, newest first, with `prev` (its state before this edit)
 * added. `body` is the card's text after the edit: pictures it still has are
 * not kept a second time (models/version-pictures.js).
 */
export function withVersion(prev, body) {
	const snap = { title: prev.title || "", body: prev.body, savedAt: activityAt(prev) };
	return packVersions(body, [snap, ...(prev.versions || [])]).slice(0, MAX_VERSIONS);
}
