// The main colors of each card's picture, so the search can find pictures
// by color ("blue", "color:teal", "crimson").
//
// Worked out on this device from a tiny copy of the picture
// (services/picture-colors.js) and kept on this device only (the settings
// row "pictureColors"): nothing about a picture leaves it. No DOM here, so
// the search and its tests can use it.

// Card id -> { h: which picture it was read from, c: [[r, g, b], …] most of the picture first }.
const found = new Map();
let version = 0;

/** Bumps whenever colors are found, so the search reads the cards again. */
export const pictureColorsVersion = () => version;

/** At start: the colors as stored. */
export function loadPictureColors(data) {
	found.clear();
	if (data && typeof data === "object")
		for (const [id, row] of Object.entries(data)) {
			if (!row || typeof row.h !== "string" || !Array.isArray(row.c)) continue;
			const c = row.c.filter((x) => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v)));
			found.set(id, { h: row.h, c });
		}
	version++;
}

/** For storing: { id: { h, c } }. */
export const pictureColorsData = () => Object.fromEntries(found);

/** A card's picture colors as [r, g, b] each (none when it has no picture, or it isn't read yet). */
export function pictureColorsOf(n) {
	const row = n && found.get(n.id);
	return row ? row.c : [];
}

/** Which picture a card's colors were read from ("" when none were). */
export const pictureColorsFor = (id) => (found.get(id) || {}).h || "";

export function setPictureColors(id, hash, colors) {
	found.set(id, { h: hash, c: colors });
	version++;
}

/** Forgets cards that are gone. Returns whether any were. */
export function prunePictureColors(ids) {
	let gone = false;
	for (const id of [...found.keys()])
		if (!ids.has(id)) {
			found.delete(id);
			gone = true;
		}
	return gone;
}

/**
 * The main colors in a picture's pixels (RGBA bytes, as getImageData gives):
 * the fullest buckets of like colors, each as its average, most of the
 * picture first. A color must cover MIN_SHARE of the picture to count, so a
 * speck of red doesn't make a picture "red".
 */
const MIN_SHARE = 0.08;
export function mainColors(data, max = 5) {
	const buckets = new Map();
	let total = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3] < 128) continue;
		total++;
		// Four levels a channel: 64 buckets.
		const key = ((data[i] >> 6) << 4) | ((data[i + 1] >> 6) << 2) | (data[i + 2] >> 6);
		const b = buckets.get(key) || [0, 0, 0, 0];
		b[0] += data[i];
		b[1] += data[i + 1];
		b[2] += data[i + 2];
		b[3]++;
		buckets.set(key, b);
	}
	if (!total) return [];
	return [...buckets.values()]
		.sort((a, b) => b[3] - a[3])
		.filter((b) => b[3] / total >= MIN_SHARE)
		.slice(0, max)
		.map((b) => [Math.round(b[0] / b[3]), Math.round(b[1] / b[3]), Math.round(b[2] / b[3])]);
}
