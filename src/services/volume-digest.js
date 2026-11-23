// Hash normalized content, not just timestamps. One digest per immutable note
// avoids repeatedly hashing large embedded pictures during unchanged syncs.
import { normalizeNotes } from "../models/note-schema.js";
import { noteJson } from "../models/volumes.js";
const hashes = new WeakMap();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((n) => n.toString(16).padStart(2, "0")).join("");
export async function volumeDigest(notes) {
	const values = await Promise.all(notes.map((note) => {
		if (!hashes.has(note)) hashes.set(note, sha(JSON.stringify(normalizeNotes([note])[0])));
		return hashes.get(note);
	}));
	return sha(values.join("|"));
}

// The cards exactly as the volume file holds them. The digest above goes through
// normalizeNotes, whose rules change between versions of the app (a new Canvas
// field, say), so two devices on different versions get different answers for the
// same file. This one only depends on the JSON, so it is what proves a file whole.
const sums = new WeakMap();
export async function fileDigest(notes) {
	const values = await Promise.all(notes.map((note) => {
		if (!sums.has(note)) sums.set(note, sha(noteJson(note).json));
		return sums.get(note);
	}));
	return sha(values.join("|"));
}
