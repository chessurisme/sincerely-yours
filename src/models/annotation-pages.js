// The reader's notes on a card, in pages. The first page is the card's
// `annotation` (as it always was, so older notes and other devices read it as
// before); any more are `annotationPages`: [{ id, body, createdAt, updatedAt }].
// Each page is a clean sheet of its own; together they're "the notes".
//
// Removing writing on purpose leaves a mark, so a sync can tell it from a loss
// (models/note-guard.js): a deleted page is kept in `pagesDeleted` ({ id: at }),
// and the first page emptied by hand sets `annotationClearedAt`.

export const FIRST_PAGE = "first";

/** Every page: [{ id, body }], the first one first. */
export function notePages(n) {
	return [{ id: FIRST_PAGE, body: (n && n.annotation) || "" }, ...((n && n.annotationPages) || [])];
}

/** All the pages as one markdown text, a divider between pages. Empty pages are left out. */
export function allNotesText(n) {
	return notePages(n)
		.map((p) => p.body.trim())
		.filter(Boolean)
		.join("\n\n---\n\n");
}

/** The note with page `id`'s text set to `body` (the first page is `annotation`). */
export function withPageBody(n, id, body, now) {
	if (id === FIRST_PAGE) {
		const { annotation, ...rest } = n;
		if (body) return { ...rest, annotation: body };
		// Emptied by hand: marked, so another copy's text isn't brought back over it.
		return annotation ? { ...rest, annotationClearedAt: now || new Date().toISOString() } : rest;
	}
	const pages = (n.annotationPages || []).map((p) => (p.id === id ? { ...p, body, updatedAt: now } : p));
	return { ...n, annotationPages: pages };
}

/** The note with a new, empty page added at the end. */
export function withNewPage(n, id, now) {
	return { ...n, annotationPages: [...(n.annotationPages || []), { id, body: "", createdAt: now, updatedAt: now }] };
}

/** The note without page `id` (never the first page, which is cleared instead). Leaves a mark that it was deleted. */
export function withoutPage(n, id, now = new Date().toISOString()) {
	if (id === FIRST_PAGE) return withPageBody(n, FIRST_PAGE, "", now);
	const pages = (n.annotationPages || []).filter((p) => p.id !== id);
	const { annotationPages, ...rest } = n;
	const pagesDeleted = { ...(n.pagesDeleted || {}), [id]: now };
	return pages.length ? { ...rest, annotationPages: pages, pagesDeleted } : { ...rest, pagesDeleted };
}

/** A note's marks of pages deleted on purpose, well-formed ({ id: at }). */
export function normalizeTombstones(map) {
	const out = {};
	if (!map || typeof map !== "object") return out;
	for (const [id, at] of Object.entries(map)) if (id && id !== FIRST_PAGE && typeof at === "string" && !isNaN(Date.parse(at))) out[id] = at;
	return out;
}

/**
 * Pages kept from a backup or another device: well-formed. Every page is kept
 * whole, as the first page is: a cap here silently dropped pages (and text)
 * the next time a copy was read from Drive.
 */
export function normalizePages(list) {
	if (!Array.isArray(list)) return [];
	return list
		.filter((p) => p && typeof p.id === "string" && p.id && p.id !== FIRST_PAGE && typeof p.body === "string")
		.map((p) => {
			const createdAt = typeof p.createdAt === "string" ? p.createdAt : "";
			return { id: p.id, body: p.body, createdAt, updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : createdAt };
		});
}
