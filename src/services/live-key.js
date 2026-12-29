// The key that locks card changes on the live line. It is a file in the app's own hidden
// folder on the person's Drive, so only their signed-in devices have it, and Ably never
// does. With a backup password on, the file is locked with that too.
import { EXPORT_SIGNATURE, LIVE_KEY_FILE } from "../config/constants.js";
import { db } from "../models/db.js";
import { openBackup, sealBackup, sealStamp } from "./backup-crypto.js";
import { createAppFile, deleteAppFile, downloadAppFile, listAppFiles } from "./google/drive.js";
import { newKeyText, readKey } from "./live-seal.js";

// A change sealed with a key this device doesn't have asks Drive at most this often.
const ASK_GAP_MS = 60 * 1000;

let cached = null; // { id, raw, fileId, stamp, cryptoKey }
let asked = 0;
let asking = null;

/** This device's key, or null: none yet, or the backup's password changed since. Drive isn't asked. */
export async function currentKey() {
	if (!cached) {
		const saved = await db.getSetting("liveKey", null);
		if (saved?.raw) cached = { ...saved, cryptoKey: await readKey(saved.raw) };
	}
	return cached && cached.stamp === (await sealStamp()) ? cached : null;
}

async function keep(row) {
	await db.setSetting("liveKey", row);
	cached = row && { ...row, cryptoKey: await readKey(row.raw) };
	return cached;
}

/** What a key file holds, when it is locked the way this device locks its backup; else null. */
async function readFile(file, stamp) {
	const text = await downloadAppFile(file.id);
	let env;
	try {
		env = JSON.parse(text);
	} catch (_) {
		return null; // not a key: a new one is made
	}
	if ((env?.locked === 1 ? `${env.lockedAt}|${env.salt}` : "") !== stamp) return null;
	const { id, key } = JSON.parse(await openBackup(text));
	return id && key ? { id, raw: key, fileId: file.id, stamp } : null;
}

async function look(make) {
	const stamp = await sealStamp();
	// Oldest first, so two devices that each made one agree on the same key.
	const files = await listAppFiles(LIVE_KEY_FILE);
	const mine = await currentKey();
	for (const file of files) {
		if (mine?.fileId === file.id) return mine;
		const row = await readFile(file, stamp);
		if (row) return keep(row);
	}
	if (!make) return keep(null);
	const id = newKeyText().replace(/\W/g, "").slice(0, 12);
	await createAppFile(LIVE_KEY_FILE, await sealBackup(JSON.stringify({ app: EXPORT_SIGNATURE, id, key: newKeyText() }), EXPORT_SIGNATURE));
	// The ones no longer locked as the backup is.
	for (const file of files) await deleteAppFile(file.id);
	return look(false);
}

/**
 * The key as Drive has it now. `make`: none there yet, so make one. Only right after a
 * good sync, when this device is known to lock the backup the way Drive's copy is.
 */
export function askForKey({ make = false } = {}) {
	asked = Date.now();
	asking ||= look(make).finally(() => {
		asking = null;
	});
	return asking;
}

/** The key named `id`, asking Drive when this device's is another one; null when it can't be had. */
export async function keyNamed(id) {
	let key = await currentKey();
	if (key?.id !== id && (asking || Date.now() - asked > ASK_GAP_MS)) key = await askForKey();
	return key?.id === id ? key : null;
}
