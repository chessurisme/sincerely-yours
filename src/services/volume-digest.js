// Hash normalized content, not just timestamps. One digest per immutable note
// avoids repeatedly hashing large embedded pictures during unchanged syncs.
import { normalizeNotes } from "../models/note-schema.js";
import { noteJson } from "../models/volumes.js";
const hashes = new WeakMap();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((n) => n.toString(16).padStart(2, "0")).join("");

// A card not hashed yet is turned into JSON on this thread (a card of pictures takes
// a while). After SLICE_MS of that, the page gets a turn before the next card, so
// the first sync of a big library doesn't freeze it for seconds.
const SLICE_MS = 8;
const HEAVY_CHARS = 200_000;
let sliceFrom = 0;
async function breathe() {
	const now = performance.now();
	if (now - sliceFrom < SLICE_MS) return;
	if (sliceFrom) await (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
	sliceFrom = performance.now();
}

/** Each card's hash, worked out in slices; a card already hashed costs nothing. */
async function hashAll(notes, cache, text) {
	const values = [];
	for (const note of notes) {
		// One card of photos at a time: its text and its bytes are let go before the next one's.
		const heavy = (note.body?.length || 0) > HEAVY_CHARS;
		if (!cache.has(note)) {
			await breathe();
			// Another digest may have hashed it while this one waited.
			if (!cache.has(note)) cache.set(note, sha(text(note)));
			if (heavy) await cache.get(note);
		}
		values.push(cache.get(note));
	}
	return sha((await Promise.all(values)).join("|"));
}

export function volumeDigest(notes) {
	return hashAll(notes, hashes, (note) => JSON.stringify(normalizeNotes([note])[0]));
}

// The cards exactly as the volume file holds them. The digest above goes through
// normalizeNotes, whose rules change between versions of the app (a new Canvas
// field, say), so two devices on different versions get different answers for the
// same file. This one only depends on the JSON, so it is what proves a file whole.
const sums = new WeakMap();
export function fileDigest(notes) {
	return hashAll(notes, sums, (note) => noteJson(note).json);
}
