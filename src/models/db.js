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

import { trackWrite } from "./persistence.js";
import { reconcileEdit, reconcileSetting, sameData } from "./note-mutation.js";
import { attachmentIndex } from "./attachments.js";
import { healVersions, packNote } from "./version-pictures.js";

let dbPromise = null;
const readCache = new Map();
function rememberNote(note) {
 if (!note) return note;
 const previous = readCache.get(note.id);
 if (previous && sameData(previous, note)) return previous;
 readCache.set(note.id, note); return note;
}
const changeListeners = new Set();
export function onDatabaseChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
function changed(detail) { for (const fn of changeListeners) { try { fn(detail); } catch (_) { /* committed already */ } } }

const STORES = ['notes', 'settings', 'files', 'space', 'space-vectors', 'safety', 'copies'];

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
  dbPromise = openAt(DB_VERSION).catch((e) => { dbPromise = null; throw e; });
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
      for (const name of ['space', 'space-vectors', 'safety', 'copies']) {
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
  const promise = open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { t.abort(); reject(e); return; }
    t.oncomplete = () => resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
  return mode === 'readwrite' ? trackWrite(promise) : promise;
}

/** One commit over notes, recovery copies, settings and attachment bytes. */
function commit({ put = [], remove = [], settings = [], files = [], precondition = null } = {}, { source = 'save' } = {}) {
  const events = [], saved = [], committedSettings = [];
  const ids = [...new Set([...put.map((p) => (p.note || p).id), ...remove.map((p) => typeof p === 'string' ? p : p.id)])];
  const promise = open().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(['notes', 'safety', 'settings', 'files'], 'readwrite');
    const notes = transaction.objectStore('notes'), safety = transaction.objectStore('safety'), settingStore = transaction.objectStore('settings');
    const currentNotes = new Map(), currentSettings = new Map();
    const keys = [...new Set([...settings.map(([key]) => key), ...(settings.some(([key]) => isSyncedKey(key)) ? [STAMPS_KEY] : [])])];
    const currentFiles = new Map();
    const fileIds = files.filter((file) => file.ifAbsent).map((file) => file.id);
    let remaining = ids.length + keys.length + fileIds.length, failure;
    transaction.oncomplete = () => resolve(saved);
    transaction.onerror = transaction.onabort = () => reject(failure || transaction.error || new Error('The save was interrupted'));
    const apply = () => {
      try {
        precondition?.({ notes: currentNotes, settings: currentSettings });
        for (const entry of put) {
          const next = entry.note || entry, old = currentNotes.get(next.id);
          if (entry.respectDeleted && (currentSettings.get('deleted')?.[next.id] || '') >= next.updatedAt) continue;
          if (entry.base && !old && !entry.allowMissing) throw new Error('This card was deleted in another copy of the app. Your edit is still here.');
          // A photo an earlier version leans on, taken off the card here, stays in its history.
          const note = healVersions(reconcileEdit(entry.base, next, old), [next, old, entry.base], old);
          notes.put(note); saved.push(note);
          if (old && !sameWriting(old, note)) {
            const lost = lostWriting(old, note);
            if (hasWriting(old)) keepCopy(safety, old, source, lost.any ? 'removed' : 'changed', lost.any);
            events.push({ id: note.id, source, lost, before: sizeOf(old), after: sizeOf(note) });
          }
        }
        const values = new Map(settings.map(([key, value, at, base, update]) => [key, { value: update ? update(currentSettings.get(key), value) : reconcileSetting(base, value, currentSettings.get(key)), at }]));
        for (const entry of remove) {
          const id = typeof entry === 'string' ? entry : entry.id;
          const old = currentNotes.get(id);
          if (entry.deletedAt && old && old.updatedAt > entry.deletedAt) continue;
          if (old && hasWriting(old)) keepCopy(safety, old, source, 'deleted', true);
          if (entry.trashedAt && old) {
            const at = new Date(Math.max(Date.parse(entry.trashedAt), Date.parse(old.updatedAt) + 1)).toISOString();
            const row = values.get('trash');
            if (row) row.value = row.value.map((e) => e.note.id === id ? { trashedAt: at, note: old } : e);
            const tombstones = values.get('deleted'); if (tombstones) tombstones.value[id] = at;
          }
          notes.delete(id);
        }
        const stamps = { ...(currentSettings.get(STAMPS_KEY) || {}) };
        let stamped = false;
        for (const [key, row] of values) {
          // A synced setting saved again as it was (the same avatar, a pane shown that was
          // already shown) gets no new stamp and is not reported: the sync has nothing to send.
          const before = currentSettings.get(key);
          if (isSyncedKey(key) && !row.at && before !== undefined && sameData(before, row.value)) continue;
          settingStore.put({ key, value: row.value });
          const at = row.at || new Date().toISOString();
          committedSettings.push([key, row.value, at, !!row.at]);
          if (isSyncedKey(key)) { stamps[key] = at; stamped = true; }
        }
        if (stamped) settingStore.put({ key: STAMPS_KEY, value: stamps });
        for (const file of files) {
          if (file.ifAbsent && currentFiles.get(file.id)) throw new Error('An attachment with this id was added during the import. Please try again.');
          const { ifAbsent: _, ...record } = file;
          transaction.objectStore('files').put({ ...record, storedAt: new Date().toISOString() });
        }
      } catch (e) { failure = e; transaction.abort(); }
    };
    const read = (store, key, map, rowValue) => {
      const req = store.get(key);
      req.onsuccess = () => { map.set(key, rowValue ? req.result?.value : req.result); if (--remaining === 0) apply(); };
    };
    if (!remaining) apply();
    else { ids.forEach((id) => read(notes, id, currentNotes)); keys.forEach((key) => read(settingStore, key, currentSettings, true)); fileIds.forEach((id) => read(transaction.objectStore('files'), id, currentFiles)); }
  })).then((result) => {
    if (writingListener) for (const e of events) { try { writingListener(e); } catch (_) { /* committed already */ } }
    for (const [key, value, at, remote] of committedSettings) if (isSyncedKey(key)) {
      noteSyncedSetting(key, value, at); if (!remote && settingListener) settingListener(key);
    }
    changed({ ids, settings: settings.map(([key]) => key) }); return result;
  });
  return trackWrite(promise);
}

// Cards read in one go by allNotes, and the setting that says old histories were packed.
const READ_AT_ONCE = 25;
const PACKED_KEY = 'historiesPacked';

export const db = {
  /**
   * Once on each device, before its cards are read: histories from before they
   * were packed (models/version-pictures.js) hold every photo again in each
   * version, too much for a phone to open. One card at a time, in one
   * transaction. The cards' own times stay, and the backup is marked as waiting,
   * so Drive's copy gets small too. Resolves how many cards were packed.
   */
  async packHistories() {
    if (await db.getSetting(PACKED_KEY, null)) return 0;
    const ids = [];
    await trackWrite(open().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(['notes', 'settings'], 'readwrite');
      const settings = transaction.objectStore('settings');
      transaction.oncomplete = resolve;
      transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('Old versions could not be made smaller'));
      transaction.objectStore('notes').openCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          const small = packNote(cursor.value);
          if (small !== cursor.value) { cursor.update(small); ids.push(small.id); }
          cursor.continue();
          return;
        }
        settings.get('trash').onsuccess = (got) => {
          const trash = got.target.result?.value;
          const next = Array.isArray(trash) ? trash.map((entry) => { const note = packNote(entry.note); return note === entry.note ? entry : { ...entry, note }; }) : [];
          const trashed = next.some((entry, i) => entry !== trash[i]);
          if (trashed) settings.put({ key: 'trash', value: next });
          if (ids.length || trashed) settings.put({ key: 'pendingBackup', value: true });
          settings.put({ key: PACKED_KEY, value: { at: new Date().toISOString(), ids } });
        };
      };
    })));
    return ids.length;
  },
  /** The cards packHistories made smaller. */
  async packedIds() { return new Set((await db.getSetting(PACKED_KEY, null))?.ids || []); },
  async allNotes() {
    // A few at a time: in one read, every photo is in memory twice at once (as it
    // was stored, and as it is handed over), which a phone may not have room for.
    const notes = [];
    await tx('notes', 'readonly', (s) => {
      const next = (after) => {
        const req = s.getAll(after === undefined ? null : IDBKeyRange.lowerBound(after, true), READ_AT_ONCE);
        req.onsuccess = () => {
          for (const n of req.result) notes.push(n);
          if (req.result.length === READ_AT_ONCE) next(req.result[READ_AT_ONCE - 1].id);
        };
      };
      next();
    });
    const ids = new Set(notes.map((n) => n.id));
    for (const id of readCache.keys()) if (!ids.has(id)) readCache.delete(id);
    return notes.map(rememberNote).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); // newest first
  },
  /** These cards as they are stored now: id -> note. One that is gone isn't in it. */
  async notesById(ids) {
    const found = new Map();
    if (!ids.length) return found;
    await tx('notes', 'readonly', (s) => {
      for (const id of ids) {
        const req = s.get(id);
        req.onsuccess = () => { if (req.result) found.set(id, rememberNote(req.result)); };
      }
    });
    return found;
  },
  getNote(id) { return tx('notes', 'readonly', (s) => s.get(id)).then(rememberNote); },
  /** Saves notes. `source` says which part of the app saved them, for the Debug page. */
  commit,
  putNote(note, options) { return commit({ put: [note] }, options); },
  putNotes(notes, options) { return commit({ put: notes }, options); },
  deleteNote(id, options) { return commit({ remove: [id] }, options); },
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
  setSetting(key, value, { at = null } = {}) { return commit({ settings: [[key, value, at]] }); },
  clearSettings() { return tx('settings', 'readwrite', (s) => s.clear()); },

  async getFile(id) {
    const row = await tx('files', 'readonly', (s) => s.get(id));
    if (row && !row.blob && row.bytes) row.blob = new Blob([row.bytes], { type: row.type || '' });
    return row;
  },
  async putFile(file) {
    file = { ...file, storedAt: new Date().toISOString() };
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

  /** Read reachability and remove expired orphans in one serialized transaction.
   * A day's grace protects a file staged by a different tab before its note. */
  collectFiles(active = []) {
    return trackWrite(open().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(['notes', 'settings', 'files'], 'readwrite');
      const notes = transaction.objectStore('notes').openCursor(), files = transaction.objectStore('files').getAllKeys();
      const values = new Map(), noteFiles = new Set();
      const keys = ['trash', 'draftFiles', 'homeBackgrounds', 'sharedDraft', 'localFileOrphans', 'copyFiles'];
      let remaining = 2 + keys.length; const removed = [];
      const sweep = () => {
        if (--remaining) return;
        const keep = new Set([...active, ...noteFiles, ...attachmentIndex((values.get('trash') || []).map((entry) => entry.note)).keys()]);
        for (const key of ['draftFiles', 'homeBackgrounds']) for (const file of values.get(key) || []) keep.add(file.id);
        for (const file of values.get('sharedDraft')?.files || []) keep.add(file.id);
        // The daily copies (models/daily-copies.js) bring cards back with their pictures.
        for (const id of values.get('copyFiles') || []) keep.add(id);
        const now = Date.now(), old = values.get('localFileOrphans') || {}, noticed = {};
        for (const id of files.result) {
          if (keep.has(id)) continue;
          const at = Number(old[id]) || now;
          if (now - at >= 86400000) { transaction.objectStore('files').delete(id); removed.push(id); }
          else noticed[id] = at;
        }
        transaction.objectStore('settings').put({ key: 'localFileOrphans', value: noticed });
      };
      // Stream notes and read file keys; never clone every attachment's bytes
      // into memory just to decide which immutable ids are still reachable.
      notes.onsuccess = () => {
        const cursor = notes.result;
        if (!cursor) return sweep();
        for (const id of attachmentIndex([cursor.value]).keys()) noteFiles.add(id);
        cursor.continue();
      };
      files.onsuccess = sweep;
      for (const key of keys) {
        const request = transaction.objectStore('settings').get(key);
        request.onsuccess = () => { values.set(key, request.result?.value); sweep(); };
      }
      transaction.oncomplete = () => resolve(removed);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    })));
  },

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

  wipe() {
    return trackWrite(open().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(STORES, 'readwrite');
      for (const store of STORES) transaction.objectStore(store).clear();
      transaction.oncomplete = () => { readCache.clear(); changed({ ids: ['*'], settings: ['*'] }); resolve(); };
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    })));
  },
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
