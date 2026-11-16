// Hash normalized content, not just timestamps. One digest per immutable note
// avoids repeatedly hashing large embedded pictures during unchanged syncs.
import { normalizeNotes } from "../models/note-schema.js";
const hashes = new WeakMap();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((n) => n.toString(16).padStart(2, "0")).join("");
export async function volumeDigest(notes) {
	const values = await Promise.all(notes.map((note) => {
		if (!hashes.has(note)) hashes.set(note, sha(JSON.stringify(normalizeNotes([note])[0])));
		return hashes.get(note);
	}));
	return sha(values.join("|"));
}
