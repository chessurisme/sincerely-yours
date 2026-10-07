// Google sign-in (Google Identity Services, browser token flow) + Drive
// appDataFolder backup. No server, no client secret.
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES, BACKUP_FILE_NAME } from './config.js';

const TOKEN_KEY = 'sy:google-token';
let tokenClient = null;
let pendingResolve = null;
let pendingReject = null;

function gisReady() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    (function poll() {
      if (window.google && google.accounts && google.accounts.oauth2) return resolve();
      if (Date.now() - start > 8000) return reject(new Error('Google sign-in did not load. Check your connection.'));
      setTimeout(poll, 100);
    })();
  });
}

function readToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
    if (t && t.expiresAt > Date.now() + 30_000) return t.token;
  } catch (_) { /* ignore */ }
  return null;
}

function writeToken(token, expiresIn) {
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + (expiresIn - 60) * 1000 }));
}

export function forgetToken() { sessionStorage.removeItem(TOKEN_KEY); }
export function hasLiveToken() { return !!readToken(); }

async function client() {
  await gisReady();
  if (tokenClient) return tokenClient;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: GOOGLE_SCOPES,
    callback: (resp) => {
      if (resp && resp.access_token) {
        writeToken(resp.access_token, Number(resp.expires_in) || 3600);
        pendingResolve && pendingResolve(resp.access_token);
      } else {
        pendingReject && pendingReject(new Error((resp && resp.error_description) || 'Sign-in was cancelled.'));
      }
      pendingResolve = pendingReject = null;
    },
    error_callback: (err) => {
      pendingReject && pendingReject(new Error(err && err.type === 'popup_closed' ? 'Sign-in was closed before finishing.' : 'Sign-in could not open. Allow pop-ups for this site and try again.'));
      pendingResolve = pendingReject = null;
    },
  });
  return tokenClient;
}

async function requestToken(prompt) {
  const tc = await client();
  return new Promise((resolve, reject) => {
    pendingResolve = resolve; pendingReject = reject;
    try { tc.requestAccessToken({ prompt }); }
    catch (e) { pendingResolve = pendingReject = null; reject(e); }
  });
}

/** Get an access token. Reuses the session token when it is still valid;
 *  otherwise Google shows its pop-up (consent the first time, a quick
 *  account confirmation after that). Only call this from an explicit,
 *  user-initiated sign-in action (e.g. the Drive backup toggle) — never
 *  from a background save, since it can surface interactive UI. */
export async function getToken() {
  const cached = readToken();
  if (cached) return cached;
  return requestToken('');
}

async function api(path, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  const res = await fetch(path, { method, headers: { Authorization: 'Bearer ' + token, ...headers }, body });
  if (res.status === 401) { forgetToken(); const err = new Error('unauthorized'); err.code = 401; throw err; }
  if (!res.ok) { const txt = await res.text().catch(() => ''); throw new Error(`Google returned ${res.status}. ${txt.slice(0, 120)}`); }
  if (raw) return res;
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

// Retry once with a fresh token if the first attempt was rejected.
// `silent: true` never shows Google's sign-in UI — it asks with prompt:
// 'none' and just fails (no popup, no page) if a token can't be reissued
// quietly. Use it for anything that can run unattended, like autosave.
async function withToken(fn, { silent = false } = {}) {
  const fresh = () => (silent ? requestToken('none') : getToken());
  let token = readToken() || (await fresh());
  try { return await fn(token); }
  catch (e) { if (e.code !== 401) throw e; token = await fresh(); return fn(token); }
}

export function fetchProfile() {
  return withToken((t) => api('https://www.googleapis.com/oauth2/v3/userinfo', { token: t }));
}

/** Download the Google profile picture and return it as a data URL (null if it can't be fetched). */
export async function fetchAvatar(url) {
  if (!url) return null;
  try {
    const sized = url.replace(/=s\d+(-c)?$/, '=s128-c');
    const res = await fetch(sized, { mode: 'cors' });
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

async function listBackups(token) {
  const q = encodeURIComponent(`name = '${BACKUP_FILE_NAME}' and trashed = false`);
  const out = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)&pageSize=10`, { token });
  return out.files || [];
}

export function findBackup({ silent = false } = {}) {
  return withToken(async (t) => (await listBackups(t))[0] || null, { silent });
}

export function uploadBackup(payload, { silent = false } = {}) {
  const json = JSON.stringify(payload);
  return withToken(async (t) => {
    const existing = (await listBackups(t))[0];
    if (existing) {
      return api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media&fields=id,modifiedTime`, {
        method: 'PATCH', token: t, headers: { 'Content-Type': 'application/json' }, body: json,
      });
    }
    const boundary = 'sy-' + Date.now();
    const meta = JSON.stringify({ name: BACKUP_FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
    return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
      method: 'POST', token: t, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
    });
  }, { silent });
}

export function downloadBackup(fileId, { silent = false } = {}) {
  return withToken((t) => api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { token: t }), { silent });
}

export function deleteBackups() {
  return withToken(async (t) => {
    const files = await listBackups(t);
    for (const f of files) await api(`https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'DELETE', token: t, raw: true });
    return files.length;
  });
}

/** Revoke the token with Google and forget it locally. */
export async function signOut() {
  const t = readToken();
  forgetToken();
  if (t && window.google && google.accounts && google.accounts.oauth2) {
    await new Promise((res) => { try { google.accounts.oauth2.revoke(t, () => res()); } catch (_) { res(); } setTimeout(res, 1500); });
  }
}
