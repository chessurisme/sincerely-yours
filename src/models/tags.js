// A note's tags: cleaning them up, and the tags in use.
import { state } from "./state.js";

/** Every tag in use, most used first: suggestions for the add-tag field and search. */
export function allTags() {
	const count = new Map();
	for (const n of state.notes) for (const t of n.tags || []) count.set(t, (count.get(t) || 0) + 1);
	return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b));
}

/** A note's tags: lowercase words, no "#", no repeats, at most 30. */
export function normalizeTags(list) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const t of list) {
		const tag = cleanTag(t);
		if (tag && !out.includes(tag)) out.push(tag);
	}
	return out.slice(0, 30);
}

export function cleanTag(t) {
	return typeof t === "string" ? t.replace(/^#+/, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) : "";
}
