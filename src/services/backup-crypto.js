// Locking the Drive backup with a password (Settings > Security & Data).
//
// With a lock on, the notes file is scrambled (AES-GCM, 256-bit) before it
// leaves the device, with a key made from the password (PBKDF2, SHA-256,
// 310,000 rounds, a random salt kept in the file). Google stores only the
// scrambled file. New attachment files are scrambled the same way; files
// uploaded before the lock stay as they were.
//
// This device keeps the key (not the password) so it can sync on its own.
// Another device asks for the password once. A lost password can't be
// recovered: nobody else holds it.
import { db } from "../models/db.js";

const ROUNDS = 310000;
const FILE_MAGIC = new TextEncoder().encode("SYENC1"); // starts a scrambled attachment

let key = null; // { cryptoKey, salt (base64), lockedAt }
let loaded = false;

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
	loaded = true;
	const saved = await db.getSetting("backupKey", null);
	if (saved && saved.raw && saved.salt) {
		const cryptoKey = await crypto.subtle.importKey("raw", unb64(saved.raw), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
		key = { cryptoKey, salt: saved.salt, lockedAt: saved.lockedAt || "" };
	}
	return key;
}

async function keep(cryptoKey, salt, lockedAt) {
	key = { cryptoKey, salt, lockedAt };
	loaded = true;
	const raw = await crypto.subtle.exportKey("raw", cryptoKey);
	await db.setSetting("backupKey", { raw: b64(raw), salt, lockedAt });
}

/** Whether this device locks the backup. */
export async function isLocked() {
	return !!(await load());
}

/** Turns the lock on with a new password (this device makes the salt). */
export async function lockWith(password) {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	await keep(await derive(password, salt), b64(salt), new Date().toISOString());
}

/** Turns the lock off on this device; returns when (for the plain backup to say so). */
export async function unlock() {
	key = null;
	loaded = true;
	await db.setSetting("backupKey", null);
	return new Date().toISOString();
}

/** The backup came down locked and this device has no key: what it needs to ask for. */
export class LockedBackupError extends Error {
	constructor(envelope) {
		super("locked_backup");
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
		if (k && env && typeof env.unlockedAt === "string" && env.unlockedAt > k.lockedAt) await unlock();
		return text;
	}
	if (!k || k.salt !== env.salt) throw new LockedBackupError(env);
	try {
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, k.cryptoKey, unb64(env.data));
		return new TextDecoder().decode(plain);
	} catch (_) {
		// The password was changed on another device: ask for the new one.
		throw new LockedBackupError(env);
	}
}

/** An attachment as it goes up: scrambled while locked. */
export async function sealFile(blob) {
	const k = await load();
	if (!k) return blob;
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.cryptoKey, await blob.arrayBuffer());
	return new Blob([FILE_MAGIC, iv, data], { type: "application/octet-stream" });
}

/** An attachment as it came down, opened if it was scrambled. */
export async function openFile(blob, type) {
	const head = new Uint8Array(await blob.slice(0, FILE_MAGIC.length).arrayBuffer());
	if (head.length < FILE_MAGIC.length || head.some((b, i) => b !== FILE_MAGIC[i])) return blob;
	const k = await load();
	if (!k) throw new Error("locked_file");
	const buf = await blob.arrayBuffer();
	const iv = buf.slice(FILE_MAGIC.length, FILE_MAGIC.length + 12);
	const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv) }, k.cryptoKey, buf.slice(FILE_MAGIC.length + 12));
	return new Blob([plain], { type: type || "application/octet-stream" });
}
