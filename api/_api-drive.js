// Reading a person's cards for the Extensions API, from the backup their
// own app keeps in their Google Drive (the app's hidden folder). The server
// has no copy of anyone's cards: each request reads Drive with the Google
// token inside the caller's key (api/_api-auth.js).
//
// A warm server remembers the files it read for a few minutes (in memory,
// never on disk), and asks Drive only which files changed. Writes are left
// as "ops", small files of their own, for the app to take in
// (src/models/api-ops.js).
import { gunzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { applyOps, KEYS_FILE, normalizeOp, OP_PREFIX, SEEN_FILE } from "../src/models/api-ops.js";
import { BACKUP_FILE_NAME, EXPORT_SIGNATURE, LIVE_KEY_FILE, SPACE_FILE_NAME } from "../src/config/constants.js";
import { unpackSpace } from "../src/models/space-pack.js";
import { isIndexDead } from "../src/models/index-merge.js";
import { normalizeIndexes } from "../src/models/index-rules.js";
import { owner } from "./_api-auth.js";

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const VOLUME_RE = /^sincerely-yours-volume-(\d{1,6})\.json$/;
const AT_ONCE = 6;
const REMEMBER_MS = 10 * 60 * 1000;
const MAX_PEOPLE = 30;
// Past this many waiting changes the app has to take them in first.
export const MAX_WAITING_OPS = 200;
const SEEN_EVERY_MS = 60 * 60 * 1000;
export const FILE_PREFIX = "sy-file-";

/** A problem to answer with (the docs' Error Handling page). */
export class ApiError extends Error {
	constructor(status, type, detail) {
		super(detail);
		this.status = status;
		this.type = type;
	}
}

const tokens = new Map(); // owner → { token, expiresAt }
const remembered = new Map(); // owner → { at, files: Map(fileId → { modifiedTime, value }) }

/** A Google access token for this account, and when it runs out (for a picture link: never longer than the token lasts). */
export async function accessFor(rt) {
	const token = await accessToken(rt);
	const had = tokens.get(owner(rt));
	return { token, expiresAt: had ? had.expiresAt : Date.now() + 60 * 60 * 1000 };
}

async function accessToken(rt) {
	const who = owner(rt);
	const had = tokens.get(who);
	if (had && had.expiresAt - 60000 > Date.now()) return had.token;
	let res;
	let data;
	try {
		res = await fetch("https://oauth2.googleapis.com/token", {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: rt }),
		});
		data = await res.json();
	} catch (_) {
		throw new ApiError(503, "Unavailable", "Google could not be reached. Try again in a moment.");
	}
	if (!res.ok || !data.access_token) {
		// Google no longer honours this sign-in (removed at myaccount.google.com, or run out).
		if (data && data.error === "invalid_grant") throw new ApiError(401, "Unauthorized", "This key's Google sign-in has ended. Sign in again in the app and make a new key.");
		throw new ApiError(503, "Unavailable", "Google would not renew access. Try again in a moment.");
	}
	tokens.set(who, { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
	if (tokens.size > 200) tokens.delete(tokens.keys().next().value);
	return data.access_token;
}

// Drive is busy now and then (5xx): a read is asked again after each of these. A write
// isn't, as the first try may have gone through.
const BUSY_WAITS_MS = [300, 1200];

async function google(rt, url, init = {}) {
	let busy = 0;
	for (let attempt = 0; ; attempt++) {
		const token = await accessToken(rt);
		let res;
		try {
			res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
		} catch (_) {
			throw new ApiError(503, "Unavailable", "Google Drive could not be reached. Try again in a moment.");
		}
		if (res.status >= 500 && !init.method && busy < BUSY_WAITS_MS.length) {
			await new Promise((done) => setTimeout(done, BUSY_WAITS_MS[busy++]));
			continue;
		}
		if (res.status === 401 && attempt === busy) {
			tokens.delete(owner(rt));
			continue;
		}
		if (res.status === 404 && init.missingOk) return null;
		if (res.status === 403 || res.status === 429) throw new ApiError(503, "Unavailable", "Google Drive is asking for a pause. Try again in a moment.");
		if (!res.ok) throw new ApiError(503, "Unavailable", `Google Drive answered ${res.status}.`);
		return res;
	}
}

/** Every file in the app's folder: [{ id, name, modifiedTime, size }] (pictures and sounds too). */
async function listFiles(rt) {
	const q = encodeURIComponent("trashed = false");
	const out = [];
	let page = "";
	do {
		const res = await google(rt, `${DRIVE}?spaces=appDataFolder&q=${q}&fields=nextPageToken,files(id,name,createdTime,modifiedTime,size)&pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
		const data = await res.json();
		out.push(...(data.files || []));
		page = data.nextPageToken || "";
	} while (page);
	return out;
}

/** A file's JSON (the app gzips what it sends up), or null when it's gone or isn't JSON. */
async function readJson(rt, id) {
	const res = await google(rt, `${DRIVE}/${id}?alt=media`, { missingOk: true });
	if (!res) return null;
	let buf = Buffer.from(await res.arrayBuffer());
	if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
	try {
		return JSON.parse(buf.toString("utf8"));
	} catch (_) {
		return null;
	}
}

async function writeJson(rt, name, data, existingId) {
	const text = JSON.stringify(data);
	if (existingId) {
		await google(rt, `${UPLOAD}/${existingId}?uploadType=media&fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: text });
		return;
	}
	const boundary = `sy-${randomBytes(8).toString("hex")}`;
	const meta = JSON.stringify({ name, parents: ["appDataFolder"], mimeType: "application/json" });
	const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
	const res = await google(rt, `${UPLOAD}?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body });
	return (await res.json().catch(() => ({}))).id || "";
}

async function inParallel(items, fn) {
	const out = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
	return out;
}

function memoryOf(rt) {
	const who = owner(rt);
	const now = Date.now();
	for (const [k, v] of remembered) if (now - v.at > REMEMBER_MS) remembered.delete(k);
	let mem = remembered.get(who);
	if (!mem) {
		if (remembered.size >= MAX_PEOPLE) remembered.delete(remembered.keys().next().value);
		mem = { at: now, files: new Map() };
		remembered.set(who, mem);
	}
	mem.at = now;
	return mem;
}

const SAFE_ID = /^[\w-]{1,100}$/;
const okNote = (n) => n && typeof n.id === "string" && SAFE_ID.test(n.id) && typeof n.body === "string" && typeof n.createdAt === "string";
const newer = (a, b) => (a.updatedAt || "") > (b.updatedAt || "") || ((a.updatedAt || "") === (b.updatedAt || "") && !!a.article && !b.article);

function cleanBoxes(list) {
	const out = [];
	for (const b of Array.isArray(list) ? list : []) {
		if (!b || typeof b.id !== "string" || typeof b.name !== "string" || !b.name.trim() || typeof b.createdAt !== "string") continue;
		const ids = (v) => (Array.isArray(v) ? v.filter((id) => typeof id === "string") : []);
		out.push({ ...b, name: b.name.trim(), cards: ids(b.cards), updatedAt: typeof b.updatedAt === "string" ? b.updatedAt : b.createdAt, ...(b.skip ? { skip: ids(b.skip) } : {}) });
	}
	return out;
}

/**
 * The caller's cards as they are now: the backup, with the waiting ops laid
 * over it. Also the grants list (so a deleted key stops working) and what is
 * needed to write.
 * @param {{ id: string, rt: string }} grant
 * @param {{ needCards?: boolean }} [opts] `needCards: false` checks the grant only.
 */
export async function loadMind(grant, { needCards = true } = {}) {
	const { rt } = grant;
	const mem = memoryOf(rt);
	const files = await listFiles(rt);
	const live = new Set(files.map((f) => f.id));
	for (const id of mem.files.keys()) if (!live.has(id)) mem.files.delete(id);
	// A file is read again only when Drive says it changed.
	const read = async (file) => {
		const had = mem.files.get(file.id);
		if (had && had.modifiedTime === file.modifiedTime) return had.value;
		const value = await readJson(rt, file.id);
		mem.files.set(file.id, { modifiedTime: file.modifiedTime, value });
		return value;
	};
	const named = (name) => files.find((f) => f.name === name) || null;

	// The grant has to be on the person's own list: taken off it, the key is dead.
	const keysFile = named(KEYS_FILE);
	const keys = keysFile ? await read(keysFile) : null;
	const entry = keys && Array.isArray(keys.keys) ? keys.keys.find((k) => k && k.id === grant.id) : null;
	if (!entry) throw new ApiError(401, "Unauthorized", "This key has been deleted.");
	// A key is used with its secret, an agent with the tokens it signed in for
	// (grant.from, api/_api-auth.js); neither may stand in for the other.
	if (grant.from && (entry.kind === "agent" ? "agent" : "key") !== grant.from) throw new ApiError(401, "Unauthorized", "This key has been deleted.");

	const seenFile = named(SEEN_FILE);
	const out = { rt, entry, seenFile, seen: (seenFile && (await read(seenFile))) || {}, name: "", notes: [], boxes: [], indexes: [], trash: [], deleted: {}, waiting: 0, hasBackup: false };
	if (!needCards) return out;

	const backupFile = named(BACKUP_FILE_NAME);
	const backup = backupFile ? await read(backupFile) : null;
	if (backup && backup.locked === 1) throw new ApiError(403, "Forbidden", "The backup is locked with a password, so only your own devices can read it. Turn the lock off in Settings, Security & Data, to use the API.");
	if (backup && backup.app === EXPORT_SIGNATURE) {
		out.hasBackup = true;
		out.name = typeof backup.name === "string" ? backup.name : "";
		const deleted = {};
		for (const [id, at] of Object.entries(backup.deleted || {})) if (typeof at === "string") deleted[id] = at;
		const byId = new Map();
		const take = (n) => {
			if (!okNote(n)) return;
			const cur = byId.get(n.id);
			if (!cur || newer(n, cur)) byId.set(n.id, n);
		};
		if (Array.isArray(backup.volumes)) {
			// A changed volume goes up as a new file under the same name, and the old one
			// stays a while (drive-sync.js: keepAfterDrop), so a name can match several
			// files. The list names the file it means (fileId); a name alone falls back
			// to the newest file of that number, never an older copy.
			const byId = new Map(files.map((f) => [f.id, f]));
			const byNumber = new Map();
			for (const f of files) {
				const m = VOLUME_RE.exec(f.name);
				if (!m) continue;
				const n = Number(m[1]);
				const had = byNumber.get(n);
				if (!had || (f.modifiedTime || "") > (had.modifiedTime || "")) byNumber.set(n, f);
			}
			const wanted = backup.volumes.map((v) => v && ((v.fileId && byId.get(v.fileId)) || byNumber.get(v.n))).filter(Boolean);
			const volumes = await inParallel(wanted, read);
			for (const v of volumes) {
				if (v && v.locked === 1) throw new ApiError(403, "Forbidden", "The backup is locked with a password, so only your own devices can read it.");
				if (v && Array.isArray(v.notes)) v.notes.forEach(take);
			}
		} else if (Array.isArray(backup.notes)) backup.notes.forEach(take);
		out.notes = [...byId.values()].filter((n) => !(deleted[n.id] && deleted[n.id] >= (n.updatedAt || "")));
		out.boxes = cleanBoxes(backup.boxes).filter((b) => !(deleted[b.id] && deleted[b.id] >= b.updatedAt));
		// Indexes (models/index-rules.js): a deleted one stays gone.
		out.indexes = normalizeIndexes(backup.indexes).filter((x) => !isIndexDead(x, deleted));
		out.trash = (Array.isArray(backup.trash) ? backup.trash : []).filter((e) => e && typeof e.trashedAt === "string" && okNote(e.note));
		out.deleted = deleted;
	}

	// Same Space's connections: written by the app, read here as they are (api/_api-same-space.js).
	const spaceFile = named(SPACE_FILE_NAME);
	const spaceData = spaceFile ? await read(spaceFile) : null;
	out.space = spaceData ? unpackSpace(spaceData) : [];
	out.bytes = files.reduce((sum, f) => sum + Number(f.size || 0), 0);
	// Read only when a change is sent live (api/_live-change.js). The oldest, as the app picks it (services/live-key.js).
	const keyFile = files.filter((f) => f.name === LIVE_KEY_FILE).sort((a, b) => ((a.createdTime || "") + a.id < (b.createdTime || "") + b.id ? -1 : 1))[0];
	out.liveKey = async () => (keyFile ? read(keyFile) : null);
	out.fileIds = fileIdsOf(files, backup && backup.app === EXPORT_SIGNATURE ? backup.fileRefs : null);

	const opFiles = files.filter((f) => f.name.startsWith(OP_PREFIX));
	const ops = (await inParallel(opFiles, read)).map(normalizeOp).filter(Boolean);
	out.waiting = opFiles.length;
	const laid = applyOps(out, ops);
	return { ...out, notes: laid.notes, boxes: laid.boxes, indexes: laid.indexes, trash: laid.trash, deleted: laid.deleted, opFiles: opFiles.length };
}

/**
 * Where each picture or sound is on Drive: attachment id → Drive file id.
 * The app sends a file up as "sy-file-<id>~plain" (or "~<lock>" when the
 * backup is locked, which the server can't open) and names the one it means in
 * the backup's `fileRefs`; the API's own uploads are plain "sy-file-<id>" until
 * the app takes them in. Only files the server can read are listed.
 */
export function fileIdsOf(files, fileRefs) {
	const out = new Map();
	const live = new Set(files.map((f) => f.id));
	for (const f of files) {
		if (!f.name.startsWith(FILE_PREFIX)) continue;
		const rest = f.name.slice(FILE_PREFIX.length);
		const cut = rest.indexOf("~");
		if (cut === -1) out.set(rest, f.id);
		else if (rest.slice(cut + 1) === "plain" && !out.has(rest.slice(0, cut))) out.set(rest.slice(0, cut), f.id);
	}
	// The backup's own word wins over a name: an older copy can share it for a while.
	for (const [id, ref] of Object.entries(fileRefs && typeof fileRefs === "object" ? fileRefs : {})) {
		if (ref && ref.variant === "plain" && typeof ref.id === "string" && live.has(ref.id)) out.set(id, ref.id);
	}
	return out;
}

// Each change gets its own time, a millisecond after the last, so changes made in
// the same millisecond keep the order they were made in (a card, then its box).
let lastAt = 0;
const nextAt = () => {
	lastAt = Math.max(Date.now(), lastAt + 1);
	return new Date(lastAt).toISOString();
};

/** Leaves a change on Drive for the app to take in. Resolves { full, file }: the op as written, and its file's id. */
export async function writeOp(mind, grant, op) {
	if (!mind.hasBackup) throw new ApiError(422, "Unprocessable", "There is no backup on Google Drive yet. Turn on Google Drive backup in the app first.");
	if (mind.waiting >= MAX_WAITING_OPS) throw new ApiError(503, "Unavailable", "Too many changes are waiting. Open Sincerely Yours so it can take them in, then try again.");
	const full = normalizeOp({ ...op, id: randomBytes(12).toString("base64url"), at: nextAt(), by: grant.id });
	if (!full) throw new ApiError(422, "Unprocessable", "That change could not be understood.");
	const file = await writeJson(mind.rt, `${OP_PREFIX}${Date.now()}-${full.id}.json`, full);
	mind.waiting++;
	return { full, file };
}

/** Notes when a key was last used, at most once an hour (the Extensions page shows it). */
export async function touchSeen(mind, grant) {
	const last = Date.parse(mind.seen[grant.id] || "") || 0;
	if (Date.now() - last < SEEN_EVERY_MS) return;
	const next = { ...mind.seen, [grant.id]: new Date().toISOString() };
	// Kept small: only the hundred most recent.
	const trimmed = Object.fromEntries(Object.entries(next).filter(([, at]) => typeof at === "string").sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, 100));
	try {
		await writeJson(mind.rt, SEEN_FILE, trimmed, mind.seenFile && mind.seenFile.id);
		mind.seen = trimmed;
	} catch (_) {
		/* only a "last used" time: the request itself goes on */
	}
}

/** A picture or sound's bytes as Drive has them (`fileIdsOf`); null when it's gone. */
export async function fileBytes(mind, fileId) {
	const driveId = mind.fileIds.get(fileId);
	if (!driveId) return null;
	const res = await google(mind.rt, `${DRIVE}/${driveId}?alt=media`, { missingOk: true });
	return res ? Buffer.from(await res.arrayBuffer()) : null;
}

/** Writes a picture or sound as "sy-file-<id>", where the app will look for it. */
export async function writeFile(mind, fileId, bytes, type) {
	const boundary = `sy-${randomBytes(8).toString("hex")}`;
	const meta = JSON.stringify({ name: FILE_PREFIX + fileId, parents: ["appDataFolder"], mimeType: type || "application/octet-stream" });
	const body = Buffer.concat([
		Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type || "application/octet-stream"}\r\n\r\n`),
		bytes,
		Buffer.from(`\r\n--${boundary}--`),
	]);
	await google(mind.rt, `${UPLOAD}?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body });
}

/** The account's Drive space: { limit (null when Google has none), used } in bytes. */
export async function accountQuota(rt) {
	const res = await google(rt, "https://www.googleapis.com/drive/v3/about?fields=storageQuota");
	const q = (await res.json()).storageQuota || {};
	return { limit: q.limit == null ? null : Number(q.limit), used: Number(q.usage || 0) };
}
