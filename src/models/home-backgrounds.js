export const MAX_HOME_BACKGROUNDS = 20;

/** Keeps only usable image metadata from a setting or backup. */
export function normalizeHomeBackgrounds(list) {
	if (!Array.isArray(list)) return [];
	const seen = new Set();
	const out = [];
	for (const item of list) {
		if (!item || typeof item.id !== "string" || !item.id || seen.has(item.id)) continue;
		if (typeof item.name !== "string" || typeof item.type !== "string" || !item.type.startsWith("image/")) continue;
		if (!Number.isFinite(item.size) || item.size < 0) continue;
		seen.add(item.id);
		out.push({ id: item.id, name: item.name, type: item.type, size: item.size });
		if (out.length === MAX_HOME_BACKGROUNDS) break;
	}
	return out;
}

/** The next saved background after the one used in the previous session. */
export function nextHomeBackground(backgrounds, previousId) {
	if (!backgrounds.length) return null;
	const previous = backgrounds.findIndex((item) => item.id === previousId);
	return backgrounds[(previous + 1) % backgrounds.length];
}
