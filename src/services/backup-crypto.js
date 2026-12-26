// Locking the Drive backup with a password (Settings > Security & Data).
//
// With a lock on, the notes file is scrambled (AES-GCM, 256-bit) before it
// leaves the device, with a key made from the password (PBKDF2, SHA-256,
// 310,000 rounds, a random salt kept in the file). Google stores only the
// scrambled file. Attachment files are migrated to a version for the new
// lock before the manifest commits.
//
// This device keeps the key (not the password) so it can sync on its own.
// Another device asks for the password once. A lost password can't be
// recovered: nobody else holds it.
import { db } from "../models/db.js";

const ROUNDS = 310000;
const FILE_MAGIC = new TextEncoder().encode("SYENC1"); // starts a scrambled attachment

let key = null; // { cryptoKey, salt (base64), lockedAt }
let loaded = false;
let loading = null;
const FILE_MAGIC_V2 = new TextEncoder().encode("SYENC2");

// A piece at a time: spreading a whole backup's bytes at once is too many
// arguments for the browser (and throws).
function b64(bytes) {
	const u8 = new Uint8Array(bytes);
	let s = "";
	for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
	return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt) {
	const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
	return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

async function load() {
 if (loaded) return key;
 if (!loading) loading = (async () => {
  const saved = await db.getSetting("backupKey", null);
  if (saved?.raw && saved.salt) key = { cryptoKey: await crypto.subtle.importKey("raw", unb64(saved.raw), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]), salt: saved.salt, lockedAt: saved.lockedAt || "" };
  loaded = true; return key;
 })().finally(() => { loading = null; });
 return loading;
}

/** Another tab committed a key transition; forget this tab's cached key. */
export async function refreshBackupKey() {
 if (loading) await loading.catch(() => {});
 loaded = false; key = null;
 return load();
}
const withBackupLock = (run) => globalThis.navigator?.locks ? navigator.locks.request("sincerely-yours-sync", run) : run();

async function historyWithCurrent() {
 const history = await db.getSetting("backupKeyHistory", []);
 const previous = await db.getSetting("backupKey", null);
 if (previous?.raw && !history.some((row) => row.salt === previous.salt)) history.push(previous);
 return history;
}

async function keep(cryptoKey, salt, lockedAt, migrating = false) {
 const raw = b64(await crypto.subtle.exportKey("raw", cryptoKey));
 const history = await historyWithCurrent();
 await db.commit({ settings: [["backupKeyHistory", history], ["backupKey", { raw, salt, lockedAt }], ["backupUnlockedAt", ""], ...(migrating ? [["backupFileMigration", true]] : [])] });
 key = { cryptoKey, salt, lockedAt }; loaded = true;
}

export async function fileVariant() {
 const stamp = await sealStamp();
 if (!stamp) return "plain";
 return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stamp)))].map((n) => n.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

export async function finishBackupMigration() {
 await db.commit({ settings: [["backupFileMigration", false], ["backupKeyHistory", []]] });
}

/** Whether this device locks the backup. */
export async function isLocked() {
	return !!(await load());
}

/** Turns the lock on with a new password (this device makes the salt). */
export async function lockWith(password) {
	return withBackupLock(async () => {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	await keep(await derive(password, salt), b64(salt), new Date().toISOString(), true);
	});
}

/** Turns the lock off on this device; returns when (for the plain backup to say so). */
export async function unlock(at = new Date().toISOString()) {
 return withBackupLock(() => applyUnlock(at));
}
async function applyUnlock(at) {
 const history = await historyWithCurrent();
 await db.commit({ settings: [["backupKeyHistory", history], ["backupKey", null], ["backupUnlockedAt", at], ["backupFileMigration", true]] });
 key = null; loaded = true; return at;
}

/** The backup came down locked and this device has no key: what it needs to ask for. */
export class LockedBackupError extends Error {
	constructor(envelope, cause) {
		super("locked_backup", { cause });
		this.envelope = envelope;
	}
}

/** A wrong password for that locked backup: false; right: the key is kept, true. */
export async function tryPassword(envelope, password) {
	const cryptoKey = await derive(password, unb64(envelope.salt));
	try {
		await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(envelope.iv) }, cryptoKey, unb64(envelope.data));
	} catch (_) {
		return false;
	}
	await keep(cryptoKey, envelope.salt, envelope.lockedAt || new Date().toISOString());
	return true;
}

/**
 * Which lock files go up under now: "" when the backup is plain, else a
 * stamp of the password in use. A volume sealed under another stamp is sent
 * up again (services/drive-sync.js), so turning the lock on, off or to a new
 * password reaches every volume.
 */
export async function sealStamp() {
	const k = await load();
	return k ? `${k.lockedAt}|${k.salt}` : "";
}

/** The backup as it goes up (text or a Blob of it): scrambled in an envelope while locked, else as is. */
export async function sealBackup(json, signature) {
	const k = await load();
	if (!k) return json;
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const bytes = typeof json === "string" ? new TextEncoder().encode(json) : new Uint8Array(await json.arrayBuffer());
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.cryptoKey, bytes);
	return JSON.stringify({ app: signature, locked: 1, salt: k.salt, iv: b64(iv), lockedAt: k.lockedAt, data: b64(data) });
}

/**
 * The backup's text as it came down, opened. A locked one needs the key
 * (LockedBackupError without it). A plain one, turned unlocked on another
 * device after this one locked it, takes this device's lock off too.
 */
export async function openBackup(text) {
	let env = null;
	try {
		env = JSON.parse(text);
	} catch (_) {
		return text;
	}
	const k = await load();
	if (!env || env.locked !== 1) {
		if (k && env && typeof env.unlockedAt === "string" && env.unlockedAt > k.lockedAt) await applyUnlock(env.unlockedAt);
		return text;
	}
	let openKey = k;
	 if (!openKey || openKey.salt !== env.salt) {
	  const old = (await db.getSetting("backupKeyHistory", [])).find((row) => row.salt === env.salt);
	  if (old) openKey = { cryptoKey: await crypto.subtle.importKey("raw", unb64(old.raw), { name: "AES-GCM" }, false, ["decrypt"]) };
	  else throw new LockedBackupError(env);
	 }
	try {
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, openKey.cryptoKey, unb64(env.data));
		return new TextDecoder().decode(plain);
	} catch (e) {
		// The password was changed on another device: ask for the new one.
		throw new LockedBackupError(env, e);
	}
}

/** An attachment as it goes up: scrambled while locked. */
export async function sealFile(blob) {
	const k = await load();
	if (!k) return blob;
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.cryptoKey, await blob.arrayBuffer());
	return new Blob([FILE_MAGIC_V2, new TextEncoder().encode(k.salt), iv, data], { type: "application/octet-stream" });
}

/** An attachment as it came down, opened if it was scrambled. */
export async function openFile(blob, type) {
 const head = new TextDecoder().decode(await blob.slice(0, 6).arrayBuffer());
 if (head !== "SYENC1" && head !== "SYENC2") return blob;
 const current = await load(), history = await db.getSetting("backupKeyHistory", []);
 const candidates = current ? [current] : [];
 for (const row of history) if (!candidates.some((k) => k.salt === row.salt)) candidates.push({ salt: row.salt, cryptoKey: await crypto.subtle.importKey("raw", unb64(row.raw), { name: "AES-GCM" }, false, ["decrypt"]) });
 const buf = await blob.arrayBuffer();
 const salt = head === "SYENC2" ? new TextDecoder().decode(buf.slice(6, 30)) : null;
 const offset = salt ? 30 : FILE_MAGIC.length;
 for (const candidate of candidates) {
  if (salt && candidate.salt !== salt) continue;
  try { const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(buf.slice(offset, offset + 12)) }, candidate.cryptoKey, buf.slice(offset + 12)); return new Blob([plain], { type: type || "application/octet-stream" }); }
  catch (_) { /* legacy files do not name their key; try the retained transition keys */ }
 }
 throw new Error("locked_file");
}
