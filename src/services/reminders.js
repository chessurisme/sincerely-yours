// Browser permission and notification I/O, separate from reminder rules.
import { report } from "../models/problems.js";
import { db } from "../models/db.js";
import { getReminders } from "../models/reminders.js";
import { dayKey, timeOfDayLabel } from "../utils/dates.js";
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
  const reminderState = getReminders();
  if (!reminderState || !reminderState.enabled || permissionState() !== 'granted') return;
  const now = new Date();
  const day = dayKey(now);
  const mins = now.getHours() * 60 + now.getMinutes();
  const log = await firedLog();
  for (const r of reminderState.times) {
    const at = r.hour * 60 + r.minute;
    // Fire if the time passed within the last 3 minutes and we haven't fired today.
    if (mins >= at && mins - at <= 3 && !log[`${r.id}:${day}`]) {
      await show(r);
      await markFired(r.id, day);
    }
  }
}

const show = (r) => notify(`${timeOfDayLabel(r.hour)} check-in. A few honest lines are enough.`, 'sy-' + r.id);

/** Shows a notification. Only once the person allowed them (askPermission). A tap brings the app back (src/sw.js). */
export async function notify(body, tag, title = 'Sincerely Yours') {
  const opts = { body, icon: '/assets/app-icons/icon-192.png', badge: '/assets/app-icons/icon-192.png', tag, renotify: false };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && reg.showNotification) return reg.showNotification(title, opts);
  } catch (_) { /* fall through */ }
  try { new Notification(title, opts); } catch (e) { report("A notification could not be shown", e, { level: "warn", part: "Reminders" }); /* iOS Safari needs the SW path */ }
}


// ---- background: periodic sync (best effort) --------------------------------

export async function syncBackground() {
  const reminderState = getReminders();
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg || !('periodicSync' in reg)) return;
    if (reminderState.enabled && reminderState.times.length) {
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(() => null);
      if (status && status.reminderState !== 'granted') return;
      await reg.periodicSync.register('sy-reminders', { minInterval: 15 * 60 * 1000 });
    } else {
      await reg.periodicSync.unregister('sy-reminders');
    }
  } catch (_) { /* unsupported or not installed */ }
}
