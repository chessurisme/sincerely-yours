// A card's earlier versions, kept when an edit changes it.
import { activityAt } from "./note.js";

export const MAX_VERSIONS = 20;

/** The card's earlier text, newest first, with `prev` (its state before this edit) added. */
export function withVersion(prev) {
	const snap = { title: prev.title || "", body: prev.body, savedAt: activityAt(prev) };
	return [snap, ...(prev.versions || [])].slice(0, MAX_VERSIONS);
}
