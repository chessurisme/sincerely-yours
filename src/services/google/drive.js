import { fetchWithDeadline } from "../request.js";
// Google Drive appDataFolder backup. Sign-in and tokens live in
// auth.js; every request here asks it for a fresh access token.
import { BACKUP_FILE_NAME, SPACE_FILE_NAME } from "../../config/constants.js";
import { OP_PREFIX } from "../../models/api-ops.js";
import { VOLUME_PREFIX } from "../../models/volumes.js";
import { dropAccessToken, getAccessToken } from "./auth.js";

async function send(path, { method, headers, body, signal }) {
  const token = await getAccessToken();
  return fetchWithDeadline(path, { method, headers: { Authorization: 'Bearer ' + token, ...headers }, body, signal }, path.includes("upload") ? 120000 : 30000);
}

// One Google API request. If Google rejects the token (401), renew it once
// and retry. Throws Error('needs_sign_in') when the user must sign in again.
async function api(path, { method = 'GET', body, headers = {}, raw = false, signal } = {}) {
  let res = await send(path, { method, headers, body, signal });
  if (res.status === 401) {
    dropAccessToken();
    res = await send(path, { method, headers, body, signal });
  }
  if (res.status === 401) { const err = new Error('unauthorized'); err.code = 401; throw err; }
  if (!res.ok) {
    const error = new Error(`Google returned ${res.status}. Please try again.`);
    error.code = res.status;
    // Google's own word for it (storageQuotaExceeded, rateLimitExceeded…), so the report can say what to do.
    try { const said = (await res.json()).error; error.reason = said?.errors?.[0]?.reason || said?.status || ''; } catch (_) { /* no more to say */ }
    throw error;
  }
  if (raw) return res;
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

export function fetchProfile() {
  return api('https://www.googleapis.com/oauth2/v3/userinfo');
}

/** Download the Google profile picture and return it as a data URL (null if it can't be fetched). */
export async function fetchAvatar(url) {
  if (!url) return null;
  try {
    const sized = url.replace(/=s\d+(-c)?$/, '=s128-c');
    // Google's photo server often answers 429 when a referrer is sent.
    const res = await fetchWithDeadline(sized, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch (_) {
    return url; // fall back to the remote URL; the <img> onerror hides it if that fails
  }
}

export async function listBackups() {
  const q = encodeURIComponent(`name = '${BACKUP_FILE_NAME}' and trashed = false`);
  const out = []; let page = '';
  do {
    const data = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=nextPageToken,files(id,name,modifiedTime,createdTime,size)&pageSize=1000${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    out.push(...(data.files || [])); page = data.nextPageToken || '';
  } while (page);
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// Google's CORS answers never show the ETag header to a page, so the tag is
// read from Drive v2's JSON body instead. The writes that check it use v2 too,
// so the tag and the If-Match that sends it back always speak the same version.

export async function backupMetadata(file) {
  const m = await api(`https://www.googleapis.com/drive/v2/files/${file.id}?fields=id,modifiedDate,etag`);
  return { id: m.id, modifiedTime: m.modifiedDate, etag: m.etag };
}

export async function findBackup() {
  const file = (await listBackups())[0];
  return file ? backupMetadata(file) : null;
}

/* The notes backup is gzipped when the browser can (text shrinks to about a
   quarter), so a device coming back has far less to download. Reading
   checks the first two bytes, so plain JSON from before still loads. */

async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return null;
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

async function readBackup(res) {
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return new TextDecoder().decode(buf);
}

/** Resolves to { id, modifiedTime } of the backup as it now is on Drive. */
export async function uploadBackup(payload, { expected } = {}) {
  // Already text when it's locked (services/backup-crypto.js sealed it), or
  // a Blob made a card at a time (utils/json-blob.js).
  const json = typeof payload === 'string' || payload instanceof Blob ? payload : JSON.stringify(payload);
  const packed = await gzip(json);
  const type = packed ? 'application/gzip' : 'application/json';
  const content = packed || json;
  const existing = expected === undefined ? await findBackup() : expected;
  if (existing) {
    if (!existing.etag) throw new Error('Drive did not provide a write precondition. The previous backup was kept.');
    const saved = await api(`https://www.googleapis.com/upload/drive/v2/files/${existing.id}?uploadType=media&fields=id,modifiedDate`, {
      method: 'PUT', headers: { 'Content-Type': type, 'If-Match': existing.etag }, body: content,
    });
    return { id: saved.id, modifiedTime: saved.modifiedDate };
  }
  const boundary = 'sy-' + Date.now();
  const meta = JSON.stringify({ name: BACKUP_FILE_NAME, parents: ['appDataFolder'], mimeType: type });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
}

/** The backup's text (JSON), unpacked if it was gzipped. */
export async function downloadBackup(fileId) {
  return readBackup(await api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { raw: true }));
}

export async function deleteBackups() {
  const space = await findAppFile(SPACE_FILE_NAME);
  const files = [...(await listBackups()), ...(await listVolumeFiles()), ...(await listAttachmentFiles()), ...(space ? [space] : [])];
  for (const f of files) await api(`https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'DELETE', raw: true });
  return files.length;
}

/* ---- the backup's volumes ----------------------------------------------------
   The cards are kept fifty to a file, "sincerely-yours-volume-0001.json" and
   so on (models/volumes.js), beside the backup file that lists them, so a
   sync moves only the volumes that changed. Gzipped like the backup. */

/** Every volume file on Drive: [{ id, name, modifiedTime, size }]. */
export async function listVolumeFiles() {
  const q = encodeURIComponent(`name contains '${VOLUME_PREFIX}' and trashed = false`);
  const out = [];
  let page = '';
  do {
    const res = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=nextPageToken,files(id,name,modifiedTime,size)&pageSize=1000${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    out.push(...(res.files || []));
    page = res.nextPageToken || '';
  } while (page);
  return out;
}

/**
 * Writes a volume's file: over the one there (`existingId`), or as a new
 * file named `name`. `payload` is its text, or a Blob of it. Resolves to
 * { id, modifiedTime, size } (size: the bytes sent, before Drive's own packing).
 */
export async function uploadVolumeFile(name, payload, existingId) {
  const packed = await gzip(payload);
  const type = packed ? 'application/gzip' : 'application/json';
  const content = packed || payload;
  const size = typeof content === 'string' ? content.length : content.size;
  const boundary = 'sy-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: type });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  const saved = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
  return { ...saved, size };
}

export function deleteVolumeFile(fileId) {
  return api(`https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE', raw: true });
}

/* ---- other files of the app's own -------------------------------------------
   Same Space's connections (services/space/sync.js) live in a file of their
   own next to the backup, gzipped like it, so a note's sync never carries them. */

export async function findAppFile(name) {
  const q = encodeURIComponent(`name = '${name}' and trashed = false`);
  const out = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)&pageSize=10`);
  return (out.files || [])[0] || null;
}

/** Writes `text` to the app's file `name` (made the first time). Resolves to { id, modifiedTime }. */
export async function uploadAppFile(name, text) {
  const packed = await gzip(text);
  const type = packed ? 'application/gzip' : 'application/json';
  const content = packed || text;
  const existing = await findAppFile(name);
  if (existing) {
    return api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH', headers: { 'Content-Type': type }, body: content,
    });
  }
  const boundary = 'sy-' + Date.now();
  const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: type });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
}

/** An app file's text, unpacked if it was gzipped. */
export async function downloadAppFile(fileId) {
  return readBackup(await api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { raw: true }));
}

/* ---- the Extensions API's files ----------------------------------------------
   A change asked for through the API waits on Drive as a small file of its
   own, "sy-api-op-…" (models/api-ops.js), until a sync takes it in
   (controllers/api-inbox.js). The list of keys and when each was last used
   are app files like any other (findAppFile, uploadAppFile). */

/** The changes waiting: [{ id, name }], oldest first. */
export async function listApiOpFiles() {
  const q = encodeURIComponent(`name contains '${OP_PREFIX}' and trashed = false`);
  const res = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name)&pageSize=1000`);
  return (res.files || []).filter((f) => f.name.startsWith(OP_PREFIX)).sort((a, b) => (a.name < b.name ? -1 : 1));
}

export function deleteAppFile(fileId) {
  return api(`https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE', raw: true });
}

/* ---- attachment files -------------------------------------------------------
   Each attachment is its own file in appDataFolder, named "sy-file-<id>".
   They never change once made (an id is never reused), so a sync only has to
   compare names: upload what Drive lacks, download what this device lacks. */

export const FILE_PREFIX = 'sy-file-';

export async function listAttachmentFiles() {
  const q = encodeURIComponent(`name contains '${FILE_PREFIX}' and trashed = false`);
  const out = [];
  let page = '';
  do {
    const res = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=nextPageToken,files(id,name,createdTime)&pageSize=1000${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    out.push(...(res.files || []));
    page = res.nextPageToken || '';
  } while (page);
  return out;
}

/** Resumable upload: one session request, then the bytes in a single PUT (any size). */
export async function uploadAttachmentFile(id, blob, type, variant = "") {
  const meta = JSON.stringify({ name: FILE_PREFIX + id + (variant ? '~' + variant : ''), parents: ['appDataFolder'], mimeType: type || 'application/octet-stream' });
  const start = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type || 'application/octet-stream' },
    body: meta,
    raw: true,
  });
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google did not start the upload');
  const res = await fetchWithDeadline(session, { method: 'PUT', headers: { 'Content-Type': type || 'application/octet-stream' }, body: blob }, 120000);
  if (!res.ok) throw new Error(`Google returned ${res.status} for an attachment`);
  return res.json();
}

/** One file's bytes. Each try gets two minutes; a try that fails or stalls is
 *  tried again (after 1s, then 3s), so one stuck file never holds up the rest. */
export async function downloadAttachmentFile(fileId) {
  for (let attempt = 0; ; attempt++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 120000);
    try {
      const res = await api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { raw: true, signal: stop.signal });
      return await res.blob();
    } catch (e) {
      // Sign-in trouble or a file Google says is gone (4xx but 429) won't fix itself.
      if (e.message === 'needs_sign_in' || e.code === 401 || /returned 4(?!29)\d\d/.test(e.message) || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, attempt ? 3000 : 1000));
    } finally {
      clearTimeout(timer);
    }
  }
}

export function deleteAttachmentFile(fileId) {
  return api(`https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE', raw: true });
}

/* ---- storage ----------------------------------------------------------------
   How full the account's Drive is (Google's own quota, which Gmail and Photos
   share), and how much of it is this app's hidden folder. */

export async function storageQuota() {
  const out = await api('https://www.googleapis.com/drive/v3/about?fields=storageQuota');
  const q = (out && out.storageQuota) || {};
  const num = (v) => (v == null ? null : Number(v));
  return { limit: num(q.limit), usage: num(q.usage) };
}

export async function appDataBytes() {
  let total = 0;
  let page = '';
  do {
    const res = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=nextPageToken,files(size)&pageSize=1000${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    for (const f of res.files || []) total += Number(f.size || 0);
    page = res.nextPageToken || '';
  } while (page);
  return total;
}

/** A duplicate first backup is removed only if nobody changed it meanwhile. */
export function deleteBackupCopy(file) {
 if (!file.etag) return Promise.reject(new Error("The backup copy has no write precondition"));
 return api(`https://www.googleapis.com/drive/v2/files/${file.id}`, { method: "DELETE", headers: { "If-Match": file.etag }, raw: true });
}
