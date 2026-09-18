// IndexedDB wrapper. Two stores: notes (by id) and settings (key/value).
import { DB_NAME, DB_VERSION } from './config.js';

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('notes')) {
        const notes = db.createObjectStore('notes', { keyPath: 'id' });
        notes.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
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
  setSetting(key, value) { return tx('settings', 'readwrite', (s) => s.put({ key, value })); },
  clearSettings() { return tx('settings', 'readwrite', (s) => s.clear()); },

  async wipe() {
    await this.clearNotes();
    await this.clearSettings();
  },
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
