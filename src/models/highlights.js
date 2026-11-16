// Stored highlight metadata, independent of the document.
export const HIGHLIGHT_COLORS = ["yellow", "orange", "green", "blue", "purple", "pink"];
/** Highlights from a backup or another device, cleaned up; [] if none. */
export function normalizeHighlights(list) {
	if (!Array.isArray(list)) return [];
	return list
		.filter((h) => h && typeof h.id === "string" && typeof h.text === "string" && h.text)
		.map((h) => ({
			id: h.id,
			color: HIGHLIGHT_COLORS.includes(h.color) ? h.color : HIGHLIGHT_COLORS[0],
			text: h.text,
			prefix: typeof h.prefix === "string" ? h.prefix : "",
			suffix: typeof h.suffix === "string" ? h.suffix : "",
			start: Number.isFinite(h.start) ? h.start : 0,
			createdAt: typeof h.createdAt === "string" ? h.createdAt : "",
		}));
}
