// IndexedDB wrapper. Six stores: notes (by id), settings (key/value),
// files (attachment blobs by id: { id, name, type, size, blob }), and for
// Same Space each card's nearest cards (space) and the AI's numbers for it
// (space-vectors), both by the card's short ID, and safety: earlier copies of
// what was written on each card (its notes pad), by note id, kept on this
// device only (models/note-guard.js). Shared by the page, the
// service worker (which stores files shared into the app) and the Same
// Space workers.
import { DB_NAME, DB_VERSION } from "../config/constants.js";
import { hasWriting, lostWriting, sameWriting, writingOf } from "./note-guard.js";
import { isSyncedKey, noteSyncedSetting, STAMPS_KEY } from "./synced-settings.js";

let dbPromise = null;

const STORES = ['notes', 'settings', 'files', 'space', 'space-vectors', 'safety'];

// Safety copies: a card's writing as it was, before it changed. One at most
// every COPY_GAP_MS while writing goes on, and always before writing is
// removed without a mark or the card is deleted; the newest MAX_COPIES kept.
const COPY_GAP_MS = 10 * 60 * 1000;
const MAX_COPIES = 30;

// Told about every change to a card's writing (the Debug page listens):
// { id, source, lost: { pages, firstPage, any }, before, after } with page and character counts.
let writingListener = null;
export function onWritingChange(fn) { writingListener = fn; }

// Told when a setting that syncs is changed on this device (controllers/sync.js
// listens, to send it to Drive): the setting's key.
let settingListener = null;
export function onSyncedSettingChange(fn) { settingListener = fn; }

const sizeOf = (n) => {
  const w = writingOf(n);
  return { pages: 1 + w.pages.length, chars: w.annotation.length + w.pages.reduce((k, p) => k + p.body.length, 0) };
};

function copyOf(n, source, why) {
  const w = writingOf(n);
  return { at: new Date().toISOString(), source, why, title: n.title || (n.article && n.article.title) || '', annotation: w.annotation, pages: w.pages };
}

/** Keeps `old`'s writing in the safety store when it's due (see COPY_GAP_MS). */
function keepCopy(safety, old, source, why, force) {
  const req = safety.get(old.id);
  req.onsuccess = () => {
    const row = req.result || { id: old.id, copies: [] };
    const last = row.copies[row.copies.length - 1];
    if (last && sameWriting(last, old)) return;
    if (!force && last && Date.now() - Date.parse(last.at) < COPY_GAP_MS) return;
    row.copies.push(copyOf(old, source, why));
    if (row.copies.length > MAX_COPIES) row.copies.splice(0, row.copies.length - MAX_COPIES);
    safety.put(row);
  };
}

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
      for (const name of ['space', 'space-vectors', 'safety']) {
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

/** One transaction over the notes and their safety copies. */
function guardedTx(fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(['notes', 'safety'], 'readwrite');
    try { fn(t.objectStore('notes'), t.objectStore('safety')); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(true);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/**
 * Writes notes, each after a look at what it replaces: writing that changed
 * is copied to the safety store first (when due), and writing removed
 * without a mark is always copied, and reported.
 */
function putGuarded(notes, source) {
  const events = [];
  return guardedTx((store, safety) => {
    for (const n of notes) {
      const req = store.get(n.id);
      req.onsuccess = () => {
        const old = req.result;
        store.put(n);
        if (!old || sameWriting(old, n)) return;
        const lost = lostWriting(old, n);
        if (hasWriting(old)) keepCopy(safety, old, source, lost.any ? 'removed' : 'changed', lost.any);
        events.push({ id: n.id, source, lost, before: sizeOf(old), after: sizeOf(n) });
      };
    }
  }).then((ok) => {
    if (writingListener) for (const e of events) { try { writingListener(e); } catch (_) { /* the save went through */ } }
    return ok;
  });
}

export const db = {
  async allNotes() {
    const notes = await tx('notes', 'readonly', (s) => s.getAll());
    return notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); // newest first
  },
  getNote(id) { return tx('notes', 'readonly', (s) => s.get(id)); },
  /** Saves notes. `source` says which part of the app saved them, for the Debug page. */
  putNote(note, { source = 'save' } = {}) { return putGuarded([note], source); },
  putNotes(notes, { source = 'save' } = {}) { return putGuarded(notes, source); },
  deleteNote(id, { source = 'delete' } = {}) {
    return guardedTx((notes, safety) => {
      const req = notes.get(id);
      req.onsuccess = () => {
        // A card going for good keeps a copy of what was written on it.
        if (req.result && hasWriting(req.result)) keepCopy(safety, req.result, source, 'deleted', true);
        notes.delete(id);
      };
    });
  },
  /** The earlier copies of a card's writing kept on this device, oldest first. */
  async safetyCopies(id) {
    const row = await tx('safety', 'readonly', (s) => s.get(id));
    return (row && row.copies) || [];
  },
  /** How many cards have earlier copies, and how many copies in all. */
  async safetyCount() {
    const rows = await tx('safety', 'readonly', (s) => s.getAll());
    return { cards: rows.length, copies: rows.reduce((k, r) => k + ((r.copies && r.copies.length) || 0), 0) };
  },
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
  /**
   * Saves a setting. One that syncs (models/synced-settings.js) is stamped
   * with when it changed, in the same write, and the sync hears of it. A
   * value that came from Drive passes `{ at }`, Drive's stamp, instead.
   */
  setSetting(key, value, { at = null } = {}) {
    if (!isSyncedKey(key)) return tx('settings', 'readwrite', (s) => s.put({ key, value }));
    const when = at || new Date().toISOString();
    return tx('settings', 'readwrite', (s) => {
      s.put({ key, value });
      const req = s.get(STAMPS_KEY);
      req.onsuccess = () => s.put({ key: STAMPS_KEY, value: { ...(req.result && req.result.value), [key]: when } });
    }).then(() => {
      noteSyncedSetting(key, value, when);
      if (!at && settingListener) settingListener(key);
    });
  },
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
    await this.clearRows('safety');
  },
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
