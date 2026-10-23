// Scrolling 24-hour time picker sheet (Screen 16).
import { time12, timeOfDayLabel } from "../../utils/dates.js";

const picker = document.getElementById('picker');
const backdrop = document.getElementById('sheet-backdrop');
const labelEl = document.getElementById('picker-label');
const timeEl = document.getElementById('picker-time');
const hoursCol = document.getElementById('wheel-hours');
const minsCol = document.getElementById('wheel-minutes');
const saveBtn = document.getElementById('picker-save');
const deleteBtn = document.getElementById('picker-delete');
const closeBtn = document.getElementById('picker-close');

const ROW = 20;
let built = false;
let state = { hour: 8, minute: 15 };
let handlers = {};

function buildCol(col, count) {
  col.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const d = document.createElement('div');
    d.className = 'wheel__item';
    d.textContent = String(i).padStart(2, '0');
    col.appendChild(d);
  }
}

function indexOf(col) { return Math.max(0, Math.min(col.children.length - 1, Math.round(col.scrollTop / ROW))); }

function paint() {
  [hoursCol, minsCol].forEach((col) => {
    const i = indexOf(col);
    Array.from(col.children).forEach((c, k) => c.classList.toggle('wheel__item--on', k === i));
  });
  state.hour = indexOf(hoursCol);
  state.minute = indexOf(minsCol);
  labelEl.textContent = timeOfDayLabel(state.hour);
  timeEl.textContent = time12(state.hour, state.minute);
}

function scrollTo(col, i, smooth) {
  col.scrollTo({ top: i * ROW, behavior: smooth ? 'smooth' : 'auto' });
}

function onScroll() { paint(); }

function keyNudge(col) {
  return (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); scrollTo(col, indexOf(col) - 1, true); }
    if (e.key === 'ArrowDown') { e.preventDefault(); scrollTo(col, indexOf(col) + 1, true); }
  };
}

function ensureBuilt() {
  if (built) return;
  buildCol(hoursCol, 24);
  buildCol(minsCol, 60);
  hoursCol.addEventListener('scroll', onScroll, { passive: true });
  minsCol.addEventListener('scroll', onScroll, { passive: true });
  hoursCol.addEventListener('keydown', keyNudge(hoursCol));
  minsCol.addEventListener('keydown', keyNudge(minsCol));
  saveBtn.addEventListener('click', () => { const s = { ...state }; closePicker(); handlers.onSave && handlers.onSave(s); });
  deleteBtn.addEventListener('click', () => { closePicker(); handlers.onDelete && handlers.onDelete(); });
  closeBtn.addEventListener('click', () => closePicker());
  built = true;
}

let closing = 0;
export function openPicker({ hour = 8, minute = 15, onSave, onDelete, deleteLabel = 'Delete' } = {}) {
  ensureBuilt();
  clearTimeout(closing);
  picker.classList.remove('is-closing');
  backdrop.classList.remove('is-closing');
  handlers = { onSave, onDelete };
  deleteBtn.textContent = deleteLabel;
  state = { hour, minute };
  picker.hidden = false;
  backdrop.hidden = false;
  backdrop.onclick = () => closePicker();
  // Layout has to exist before scrollTop sticks.
  requestAnimationFrame(() => {
    scrollTo(hoursCol, hour, false);
    scrollTo(minsCol, minute, false);
    paint();
    hoursCol.focus({ preventScroll: true });
  });
}

export function closePicker() {
  if (picker.hidden) return;
  backdrop.onclick = null;
  picker.classList.add('is-closing');
  backdrop.classList.add('is-closing');
  closing = setTimeout(() => {
    picker.hidden = true;
    backdrop.hidden = true;
    picker.classList.remove('is-closing');
    backdrop.classList.remove('is-closing');
  }, 320);
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !picker.hidden) closePicker(); });
