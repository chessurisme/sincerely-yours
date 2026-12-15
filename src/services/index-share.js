// An Index as a file to share with another account, and bringing one in.
// The rules (what goes in, new ids) are models/index-share.js; this reads and
// writes the ZIP: index.json, and files/<id> for each file the cards use.
import { attachmentIndex } from "../models/attachments.js";
import { db, uid } from "../models/db.js";
import { PACK_FORMAT, PACK_VERSION, packIndex, readPack, unpackIndex } from "../models/index-share.js";
import { normalizeIndexes, sortIndexes } from "../models/index-rules.js";
import { state } from "../models/state.js";
import { readZipFiles, zipFiles } from "../utils/zip.js";

const MAX_FILE = 1024 * 1024 * 1024;
const digest = async (blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The Index `rootId` as a ZIP: { blob, cards, privateLeft, missing }. A file
 * that is not on this device (not downloaded from Drive yet) is left out and
 * counted in `missing`; its card still goes.
 */
export async function exportIndex(rootId, { withPrivate = false } = {}) {
	const pack = packIndex({ rootId, indexes: state.indexes, notes: state.notes, withPrivate });
	if (!pack) throw new Error("This Index is gone.");
	const entries = [];
	const files = [];
	let missing = 0;
	for (const [id, meta] of attachmentIndex(pack.notes)) {
		const row = await db.getFile(id);
		if (!row?.blob) {
			missing++;
			continue;
		}
		files.push({ ...meta, sha256: await digest(row.blob) });
		entries.push({ name: `files/${id}`, blob: row.blob });
	}
	const { privateLeft, ...data } = pack;
	const manifest = { format: PACK_FORMAT, version: PACK_VERSION, exportedAt: new Date().toISOString(), ...data, files };
	entries.unshift({ name: "index.json", blob: new Blob([JSON.stringify(manifest)], { type: "application/json" }) });
	return { blob: await zipFiles(entries), cards: pack.notes.length, privateLeft, missing };
}

/** A shared Index file, checked: { pack, files }. Throws in plain words when it can't be read. */
export async function readIndexFile(file) {
	if (file.size > MAX_FILE) throw new Error("This file is bigger than 1 GB, the most the app can bring in.");
	let entries;
	try {
		entries = await readZipFiles(file);
	} catch (_) {
		throw new Error("This file is not a shared Index. Pick a file that ends in .sy-index.zip.");
	}
	const manifestFile = entries.get("index.json");
	if (!manifestFile) throw new Error("This file is not a shared Index. Pick a file that ends in .sy-index.zip.");
	let manifest;
	try {
		manifest = JSON.parse(await manifestFile.text());
	} catch (_) {
		manifest = null;
	}
	const pack = readPack(manifest);
	if (!pack) throw new Error("This shared Index is damaged or from a newer app. Nothing was added.");
	const wanted = attachmentIndex(pack.notes);
	const files = [];
	for (const meta of Array.isArray(manifest.files) ? manifest.files : []) {
		if (!meta || typeof meta.id !== "string" || !wanted.has(meta.id)) continue;
		const blob = entries.get(`files/${meta.id}`);
		if (!blob || !/^[0-9a-f]{64}$/.test(meta.sha256) || (await digest(blob)) !== meta.sha256) throw new Error("A file inside this shared Index is damaged. Nothing was added.");
		files.push({ id: meta.id, name: String(meta.name || "File"), type: String(meta.type || ""), bytes: await blob.arrayBuffer() });
	}
	return { pack, files };
}

/**
 * Brings a shared Index in as new cards and Indexes, in one save. Never
 * writes over anything already here. Resolves { index, cards, missingFiles }.
 */
export async function importIndex({ pack, files }) {
	const now = new Date().toISOString();
	const { root, indexes, notes, fileIds } = unpackIndex(pack, { now, newId: uid });
	const byId = new Map(files.map((f) => [f.id, f]));
	const newFiles = [];
	let missingFiles = 0;
	for (const [old, next] of fileIds) {
		const f = byId.get(old);
		if (!f) {
			missingFiles++;
			continue;
		}
		newFiles.push({ id: next, name: f.name, type: f.type, size: f.bytes.byteLength, bytes: f.bytes, ifAbsent: true });
	}
	const clean = normalizeIndexes(indexes);
	await db.commit(
		{
			put: notes.map((note) => ({ note, allowMissing: true })),
			// Added to the Indexes as they are at the moment of saving, never in place of them.
			settings: [["indexes", clean, null, null, (current, value) => [...(Array.isArray(current) ? current : []), ...value]]],
			files: newFiles,
		},
		{ source: "import" },
	);
	state.notes = await db.allNotes();
	state.indexes = sortIndexes(normalizeIndexes(await db.getSetting("indexes", [])));
	return { index: state.indexes.find((x) => x.id === root) || null, cards: notes.length, missingFiles };
}
