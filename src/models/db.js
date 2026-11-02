// IndexedDB wrapper. Five stores: notes (by id), settings (key/value),
// files (attachment blobs by id: { id, name, type, size, blob }), and for
// Same Space each card's nearest cards (space) and the AI's numbers for it
// (space-vectors), both by the card's short ID. Shared by the page, the
// service worker (which stores files shared into the app) and the Same
// Space workers.
import { DB_NAME, DB_VERSION } from "../config/constants.js";

let dbPromise = null;

const STORES = ['notes', 'settings', 'files', 'space', 'space-vectors'];

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = openAt(DB_VERSION);
  return dbPromise;
}

// Opens the database. If a store is missing anyway (a database already at
// this version from an older build), it opens once more one version up, which
// runs the upgrade that creates it.
function openAt(version) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, version);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('notes')) {
        const notes = db.createObjectStore('notes', { keyPath: 'id' });
        notes.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'id' });
      }
      for (const name of ['space', 'space-vectors']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (STORES.some((s) => !db.objectStoreNames.contains(s))) {
        const next = db.version + 1;
        db.close();
        openAt(next).then(resolve, reject);
        return;
      }
      // A newer version (another tab, the service worker) needs the schema: step aside.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      // Already newer than this build asks for (a repair went one up): open it as it is.
      if (req.error && req.error.name === 'VersionError' && version !== undefined) openAt(undefined).then(resolve, reject);
      else reject(req.error);
    };
    // An open copy of the app still on the old version holds the upgrade up
    // until it closes; let the page say so (controllers/app.js) instead of hanging silently.
    req.onblocked = () => {
      if (typeof globalThis.dispatchEvent === 'function') globalThis.dispatchEvent(new Event('sy-db-blocked'));
    };
  });
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const db = {
  async allNotes() {
    const notes = await tx('notes', 'readonly', (s) => s.getAll());
    return notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); // newest first
  },
  getNote(id) { return tx('notes', 'readonly', (s) => s.get(id)); },
  putNote(note) { return tx('notes', 'readwrite', (s) => s.put(note)); },
  putNotes(notes) {
    return tx('notes', 'readwrite', (s) => { notes.forEach((n) => s.put(n)); return true; });
  },
  deleteNote(id) { return tx('notes', 'readwrite', (s) => s.delete(id)); },
  clearNotes() { return tx('notes', 'readwrite', (s) => s.clear()); },

  async getSetting(key, fallback) {
    const row = await tx('settings', 'readonly', (s) => s.get(key));
    return row ? row.value : fallback;
  },
  /** Every setting in one read: key -> value. */
  async allSettings() {
    const rows = await tx('settings', 'readonly', (s) => s.getAll());
    return new Map(rows.map((r) => [r.key, r.value]));
  },
  setSetting(key, value) { return tx('settings', 'readwrite', (s) => s.put({ key, value })); },
  clearSettings() { return tx('settings', 'readwrite', (s) => s.clear()); },

  async getFile(id) {
    const row = await tx('files', 'readonly', (s) => s.get(id));
    if (row && !row.blob && row.bytes) row.blob = new Blob([row.bytes], { type: row.type || '' });
    return row;
  },
  async putFile(file) {
    try {
      return await tx('files', 'readwrite', (s) => s.put(file));
    } catch (e) {
      if (!file.blob) throw e;
      // Some browsers (Safari, private windows) can't keep a Blob in
      // IndexedDB; keep the raw bytes instead and rebuild the Blob on read.
      const { blob, ...rest } = file;
      const bytes = await blob.arrayBuffer();
      return tx('files', 'readwrite', (s) => s.put({ ...rest, bytes }));
    }
  },
  deleteFile(id) { return tx('files', 'readwrite', (s) => s.delete(id)); },
  fileIds() { return tx('files', 'readonly', (s) => s.getAllKeys()); },

  // Same Space's stores ('space', 'space-vectors'): rows by a card's short ID.
  allRows(store) { return tx(store, 'readonly', (s) => s.getAll()); },
  getRow(store, id) { return tx(store, 'readonly', (s) => s.get(id)); },
  putRows(store, rows) {
    return tx(store, 'readwrite', (s) => { rows.forEach((r) => s.put(r)); return true; });
  },
  deleteRows(store, ids) {
    return tx(store, 'readwrite', (s) => { ids.forEach((id) => s.delete(id)); return true; });
  },
  clearRows(store) { return tx(store, 'readwrite', (s) => s.clear()); },

  async wipe() {
    await this.clearNotes();
    await this.clearSettings();
    await tx('files', 'readwrite', (s) => s.clear());
    await this.clearRows('space');
    await this.clearRows('space-vectors');
  },
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
