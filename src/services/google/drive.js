// Google Drive appDataFolder backup. Sign-in and tokens live in
// auth.js; every request here asks it for a fresh access token.
import { BACKUP_FILE_NAME } from "../../config/constants.js";
import { dropAccessToken, getAccessToken } from "./auth.js";

async function send(path, { method, headers, body }) {
  const token = await getAccessToken();
  return fetch(path, { method, headers: { Authorization: 'Bearer ' + token, ...headers }, body });
}

// One Google API request. If Google rejects the token (401), renew it once
// and retry. Throws Error('needs_sign_in') when the user must sign in again.
async function api(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  let res = await send(path, { method, headers, body });
  if (res.status === 401) {
    dropAccessToken();
    res = await send(path, { method, headers, body });
  }
  if (res.status === 401) { const err = new Error('unauthorized'); err.code = 401; throw err; }
  if (!res.ok) { const txt = await res.text().catch(() => ''); throw new Error(`Google returned ${res.status}. ${txt.slice(0, 120)}`); }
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
    const res = await fetch(sized, { mode: 'cors', referrerPolicy: 'no-referrer' });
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

async function listBackups() {
  const q = encodeURIComponent(`name = '${BACKUP_FILE_NAME}' and trashed = false`);
  const out = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)&pageSize=10`);
  return out.files || [];
}

export async function findBackup() {
  return (await listBackups())[0] || null;
}

export async function uploadBackup(payload) {
  const json = JSON.stringify(payload);
  const existing = (await listBackups())[0];
  if (existing) {
    return api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json,
    });
  }
  const boundary = 'sy-' + Date.now();
  const meta = JSON.stringify({ name: BACKUP_FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
}

export function downloadBackup(fileId) {
  return api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
}

export async function deleteBackups() {
  const files = [...(await listBackups()), ...(await listAttachmentFiles())];
  for (const f of files) await api(`https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'DELETE', raw: true });
  return files.length;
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
export async function uploadAttachmentFile(id, blob, type) {
  const meta = JSON.stringify({ name: FILE_PREFIX + id, parents: ['appDataFolder'], mimeType: type || 'application/octet-stream' });
  const start = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type || 'application/octet-stream' },
    body: meta,
    raw: true,
  });
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google did not start the upload');
  const res = await fetch(session, { method: 'PUT', headers: { 'Content-Type': type || 'application/octet-stream' }, body: blob });
  if (!res.ok) throw new Error(`Google returned ${res.status} for an attachment`);
}

export async function downloadAttachmentFile(fileId) {
  const res = await api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { raw: true });
  return res.blob();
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
