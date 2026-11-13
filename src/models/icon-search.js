// Finding icons by their name and by the words Lucide tags them with ("home"
// finds "house"). `tags` maps an icon name to its tag words, as one string
// (config/lucide-tags.txt); without it, names are all there is to search.

/** How well one word fits an icon: 0 is best, -1 is no fit. */
function fit(w, name, parts, extra) {
	if (parts.includes(w)) return name === w ? 0 : 1; // a whole word of its name
	if (name.startsWith(w)) return 2; // the start of its name
	const tagged = extra ? extra.split(" ") : [];
	if (tagged.includes(w)) return 3; // a tag, exactly
	if (name.includes(w)) return 4; // hidden inside its name ("love" in "clover")
	if (tagged.some((t) => t.startsWith(w))) return 5;
	return extra && extra.includes(w) ? 6 : -1;
}

/**
 * The icon names that fit every word of `query`, best first: name matches
 * before tag matches, then shorter names. With no query, the first `max`.
 */
export function searchIcons(names, tags, query, max = 300) {
	const words = String(query).toLowerCase().split(/[\s-]+/).filter(Boolean);
	if (!words.length) return names.slice(0, max);
	const hits = [];
	for (const name of names) {
		const parts = name.split("-");
		const extra = (tags && tags[name]) || "";
		let worst = 0;
		let sum = 0;
		for (const w of words) {
			const s = fit(w, name, parts, extra);
			if (s < 0) {
				worst = -1;
				break;
			}
			worst = Math.max(worst, s);
			sum += s;
		}
		if (worst >= 0) hits.push([worst, sum, name.length, name]);
	}
	return hits
		.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || (a[3] < b[3] ? -1 : 1))
		.slice(0, max)
		.map((h) => h[3]);
}
