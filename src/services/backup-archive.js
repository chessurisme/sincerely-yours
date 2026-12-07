// Self-contained local recovery files. Credentials and encryption keys never
// enter this format. Legacy JSON remains readable alongside the archive.
import { db } from "../models/db.js";
import { payload, parseBackup } from "../models/backup.js";
import { attachmentIndex, normalizeAttachments } from "../models/attachments.js";
import { state } from "../models/state.js";
import { zipFiles, readZipFiles } from "../utils/zip.js";

const digest = async (blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Every file the cards and the trash use, plus `extra` (home backgrounds, the draft's), by id. */
export function wantedFiles(data, extra = []) {
	const wanted = attachmentIndex([...data.notes, ...data.trash.map((e) => e.note)]);
	for (const meta of extra) if (meta && typeof meta.id === "string" && meta.id) wanted.set(meta.id, meta);
	return wanted;
}

/** The archive's entries ([{ name, blob }]): `blobs` is [[meta, blob]], one for every file `data` uses. */
export async function archiveEntries(data, blobs, local = {}) {
	const files = [], entries = [];
	for (const [meta, blob] of blobs) {
		files.push({ ...meta, sha256: await digest(blob) });
		entries.push({ name: `files/${meta.id}`, blob });
	}
	const manifest = { format: "sincerely-yours-archive", version: 1, data, files, local };
	entries.unshift({ name: "backup.json", blob: new Blob([JSON.stringify(manifest)], { type: "application/json" }) });
	return entries;
}

/** The archive itself, as a ZIP. */
export async function buildArchive(data, blobs, local = {}) {
	return zipFiles(await archiveEntries(data, blobs, local));
}

export async function exportArchive() {
	const data = payload();
	const blobs = [];
	for (const [id, meta] of wantedFiles(data, [...state.homeBackgrounds, ...state.draft.files])) {
		const row = await db.getFile(id);
		if (!row?.blob) throw new Error("Some files are missing on this device. Restore them from Drive before downloading a complete backup.");
		blobs.push([meta, row.blob]);
	}
	return buildArchive(data, blobs, { draft: state.draft, drafts: state.drafts });
}

export async function readArchive(file) {
	if (file.size > 1024 * 1024 * 1024) throw new Error("This backup is larger than the 1 GiB import limit");
	if (new Uint8Array(await file.slice(0, 2).arrayBuffer()).join() !== "80,75") {
		if (file.size > 256 * 1024 * 1024) throw new Error("This JSON backup is too large; use a recovery archive");
		const data = parseBackup(await file.text());
		if (!data) throw new Error("This backup is damaged or uses an unsupported version");
		if (data.volumes) throw new Error("This is a Drive index, not a complete export. Restore it through Google Drive, then download a recovery archive.");
		return { data, files: [], legacy: true };
	}
	const entries = await readZipFiles(file);
	const manifestFile = entries.get("backup.json");
	if (!manifestFile || manifestFile.size > 256 * 1024 * 1024) throw new Error("The backup manifest is missing or too large");
	const manifest = JSON.parse(await manifestFile.text());
	if (manifest.format !== "sincerely-yours-archive" || manifest.version !== 1 || !Array.isArray(manifest.files)) throw new Error("Unsupported backup archive version");
	const data = parseBackup(manifest.data);
	if (!data || data.rejected) throw new Error("The backup contains invalid notes; no data was imported");
	const files = [], ids = new Set();
	for (const meta of manifest.files) {
		if (!meta || !/^[\w-]{1,100}$/.test(meta.id) || ids.has(meta.id)) throw new Error("Invalid attachment identifier");
		ids.add(meta.id);
		const blob = entries.get(`files/${meta.id}`);
		if (!blob || !/^[0-9a-f]{64}$/.test(meta.sha256) || await digest(blob) !== meta.sha256) throw new Error("A backup file is missing or failed its checksum");
		// Raw bytes retain Safari/private-window compatibility.
		files.push({ id: meta.id, name: String(meta.name || "File"), type: String(meta.type || ""), size: blob.size, bytes: await blob.arrayBuffer() });
	}
	const local = manifest.local || {};
	const draft = local.draft && typeof local.draft === "object" ? { title: String(local.draft.title || ""), body: String(local.draft.body || ""), files: normalizeAttachments(local.draft.files) } : { title: "", body: "", files: [] };
	if (draft.files.length !== (local.draft?.files || []).length) throw new Error("The backup contains an invalid draft attachment");
	const drafts = (Array.isArray(local.drafts) ? local.drafts : []).slice(0, 10).filter((d) => d && /^[\w-]{1,100}$/.test(d.id) && typeof d.body === "string" && typeof d.title === "string" && Number.isFinite(Date.parse(d.savedAt))).map(({ id, title, body, savedAt }) => ({ id, title, body, savedAt }));
	const wanted = attachmentIndex([...data.notes, ...data.trash.map((e) => e.note), { attachments: draft.files }]);
	for (const row of data.settings.homeBackgrounds?.value || []) wanted.set(row.id, row);
	for (const id of wanted.keys()) if (!ids.has(id)) throw new Error("The backup is missing a referenced attachment");
	return { data, files, local: { draft, drafts }, legacy: false };
}
