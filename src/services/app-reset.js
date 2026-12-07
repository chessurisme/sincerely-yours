// Reset the app: erase everything this site keeps on this device (the
// database, saved preferences, the offline copy of the app) so the next open
// starts as new. Google Drive is never touched. Small and in the first load on
// purpose: when part of the app fails to download, this still has to work.
import { DB_NAME } from "../config/constants.js";

function deleteDatabase(name) {
	return new Promise((resolve, reject) => {
		const req = indexedDB.deleteDatabase(name);
		req.onsuccess = () => resolve();
		req.onerror = () => reject(req.error);
		// Another tab still holds it open; the delete waits for it, so say so.
		req.onblocked = () => reject(Object.assign(new Error("Close every other tab or window of Sincerely Yours, then try again."), { name: "BlockedError" }));
	});
}

/** Erases this device's data. Rejects, with nothing more erased, when another tab holds the database. */
export async function resetApp() {
	if (typeof indexedDB !== "undefined") {
		await deleteDatabase(DB_NAME);
		// Any other database of this site (an on-device model's cache, say).
		const others = (await indexedDB.databases?.().catch(() => [])) || [];
		for (const { name } of others) if (name && name !== DB_NAME) await deleteDatabase(name).catch(() => {});
	}
	try { localStorage.clear(); } catch (_) { /* storage turned off */ }
	try { sessionStorage.clear(); } catch (_) { /* storage turned off */ }
	try {
		for (const key of await caches.keys()) await caches.delete(key);
	} catch (_) { /* no Cache Storage here */ }
	try {
		for (const reg of (await navigator.serviceWorker?.getRegistrations()) || []) await reg.unregister();
	} catch (_) { /* no service worker here */ }
}
