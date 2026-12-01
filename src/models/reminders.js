// Daily reminder settings, included in the optional Drive backup. No push server: the page checks while it is
// open, and the service worker checks on periodic background sync where the
// browser supports it (installed PWA on Android/desktop Chromium).
import { time12, timeOfDayLabel } from "../utils/dates.js";
import { db, uid } from "./db.js";

const KEY = 'reminders';
const DEFAULTS = { enabled: false, times: [{ id: 'r-morning', hour: 8, minute: 15 }, { id: 'r-evening', hour: 21, minute: 0 }] };
let state = null;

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
}

export async function setEnabled(on) {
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
