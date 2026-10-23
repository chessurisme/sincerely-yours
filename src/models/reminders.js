// Local-only daily reminders. No push server: the page checks while it is
// open, and the service worker checks on periodic background sync where the
// browser supports it (installed PWA on Android/desktop Chromium).
import { dayKey, time12, timeOfDayLabel } from "../utils/dates.js";
import { db, uid } from "./db.js";

const KEY = 'reminders';
const DEFAULTS = { enabled: false, times: [{ id: 'r-morning', hour: 8, minute: 15 }, { id: 'r-evening', hour: 21, minute: 0 }] };
let state = null;
let timer = 0;

export async function loadReminders() {
  state = await db.getSetting(KEY, null);
  if (!state) { state = structuredClone(DEFAULTS); await db.setSetting(KEY, state); }
  state.times.sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  return state;
}

export function getReminders() { return state; }

async function save() {
  state.times.sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  await db.setSetting(KEY, state);
  syncBackground(); // best effort, never block the UI on it
}

export async function setEnabled(on) {
  if (on) {
    const ok = await askPermission();
    if (!ok) return false;
  }
  state.enabled = on;
  await save();
  return true;
}

export async function addReminder(hour, minute) {
  state.times.push({ id: uid(), hour, minute });
  await save();
}
export async function updateReminder(id, hour, minute) {
  const r = state.times.find((t) => t.id === id);
  if (r) { r.hour = hour; r.minute = minute; await save(); }
}
export async function removeReminder(id) {
  state.times = state.times.filter((t) => t.id !== id);
  await save();
}

export function describe(r) { return { label: timeOfDayLabel(r.hour), time: time12(r.hour, r.minute) }; }

export function permissionState() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission; // granted | denied | default
}

export async function askPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const r = await Notification.requestPermission();
  return r === 'granted';
}

// ---- firing while the page is open -----------------------------------------

async function firedLog() { return db.getSetting('reminderLog', {}); }

async function markFired(id, day) {
  const log = await firedLog();
  Object.keys(log).forEach((k) => { if (!k.endsWith(day)) delete log[k]; }); // keep only today
  log[`${id}:${day}`] = Date.now();
  await db.setSetting('reminderLog', log);
}

export async function checkDue() {
  if (!state || !state.enabled || permissionState() !== 'granted') return;
  const now = new Date();
  const day = dayKey(now);
  const mins = now.getHours() * 60 + now.getMinutes();
  const log = await firedLog();
  for (const r of state.times) {
    const at = r.hour * 60 + r.minute;
    // Fire if the time passed within the last 3 minutes and we haven't fired today.
    if (mins >= at && mins - at <= 3 && !log[`${r.id}:${day}`]) {
      await show(r);
      await markFired(r.id, day);
    }
  }
}

async function show(r) {
  const title = 'Sincerely Yours';
  const body = `${timeOfDayLabel(r.hour)} check-in. A few honest lines are enough.`;
  const opts = { body, icon: '/assets/app-icons/icon-192.png', badge: '/assets/app-icons/icon-192.png', tag: 'sy-' + r.id, renotify: false };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && reg.showNotification) return reg.showNotification(title, opts);
  } catch (_) { /* fall through */ }
  try { new Notification(title, opts); } catch (_) { /* iOS Safari needs the SW path */ }
}

export function startClock() {
  clearInterval(timer);
  checkDue();
  timer = setInterval(checkDue, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDue(); });
}

// ---- background: periodic sync (best effort) --------------------------------

async function syncBackground() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg || !('periodicSync' in reg)) return;
    if (state.enabled && state.times.length) {
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(() => null);
      if (status && status.state !== 'granted') return;
      await reg.periodicSync.register('sy-reminders', { minInterval: 15 * 60 * 1000 });
    } else {
      await reg.periodicSync.unregister('sy-reminders');
    }
  } catch (_) { /* unsupported or not installed */ }
}
