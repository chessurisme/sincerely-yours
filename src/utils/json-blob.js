// The backup as JSON, made a piece at a time.
//
// JSON.stringify on every card at once (hundreds of cards with saved pages)
// freezes a phone for half a second or more. This makes the very same JSON,
// but one card at a time, with a short break for the page whenever a slice
// of work has run for a few milliseconds. The text goes into a Blob in
// chunks, so there is never one giant string in memory either.

const SLICE_MS = 8;
const CHUNK_CHARS = 512 * 1024;

// A real break: taps, scrolling and drawing go first. (scheduler.yield()
// would come straight back ahead of them, which is not what a background
// upload wants.)
const pause = () => new Promise((r) => setTimeout(r, 0));

/**
 * Resolves to a Blob holding exactly JSON.stringify(data) for a plain object:
 * its arrays at the top level are written one item at a time.
 */
export async function jsonBlob(data) {
	const blobs = [];
	let parts = [];
	let chars = 0;
	let started = performance.now();
	const add = async (s) => {
		parts.push(s);
		chars += s.length;
		if (chars >= CHUNK_CHARS) {
			blobs.push(new Blob(parts));
			parts = [];
			chars = 0;
		}
		if (performance.now() - started > SLICE_MS) {
			await pause();
			started = performance.now();
		}
	};
	let first = true;
	await add("{");
	for (const [key, value] of Object.entries(data)) {
		const one = Array.isArray(value) ? null : JSON.stringify(value);
		if (!Array.isArray(value) && one === undefined) continue; // undefined and functions are left out, as JSON.stringify does
		await add(`${first ? "" : ","}${JSON.stringify(key)}:`);
		first = false;
		if (one !== null) {
			await add(one);
			continue;
		}
		await add("[");
		for (let i = 0; i < value.length; i++) {
			const item = JSON.stringify(value[i]);
			await add(`${i ? "," : ""}${item === undefined ? "null" : item}`);
		}
		await add("]");
	}
	await add("}");
	blobs.push(new Blob(parts));
	return new Blob(blobs, { type: "application/json" });
}
