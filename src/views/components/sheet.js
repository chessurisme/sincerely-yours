// Bottom sheets (modals) and the toast.
import { pulse } from '../../utils/motion.js';

const backdrop = document.getElementById('sheet-backdrop');
const sheet = document.getElementById('sheet');
const titleEl = document.getElementById('sheet-title');
const bodyEl = document.getElementById('sheet-body');
const closeBtn = document.getElementById('sheet-close');
const toastEl = document.getElementById('toast');

let current = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/**
 * showSheet({
 *   tone: 'neutral' | 'danger' | 'dark',
 *   title, text,
 *   content: Node,             // optional rich body, after the text
 *   progress: false,           // adds a progress bar; returns setProgress(0..1)
 *   dismissible: true,         // X and backdrop close it
 *   actions: [{ label, style: 'dark'|'outline'|'white'|'ghost'|'outline-danger', onClick, close: true }]
 * })
 */
export function showSheet(opts) {
  clearTimeout(closing);
  sheet.classList.remove('is-closing');
  backdrop.classList.remove('is-closing');
  current = opts;
  const toneClass = opts.tone === 'danger' ? ' sheet--danger' : opts.tone === 'dark' ? ' sheet--dark' : '';
  sheet.className = 'sheet' + toneClass;
  titleEl.textContent = opts.title || '';
  bodyEl.innerHTML = '';

  if (opts.text) bodyEl.appendChild(el('p', 'sheet__text', opts.text));
  if (opts.content) bodyEl.appendChild(opts.content);

  let setProgress = null;
  if (opts.progress) {
    const bar = el('div', 'progress');
    const fill = el('div', 'progress__fill');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
    bar.appendChild(fill); bodyEl.appendChild(bar);
    setProgress = (p) => { const pct = Math.max(0, Math.min(100, Math.round(p * 100))); fill.style.width = pct + '%'; bar.setAttribute('aria-valuenow', String(pct)); };
    setProgress(0);
  }

  if (opts.actions && opts.actions.length) {
    const wrap = el('div', 'sheet__actions');
    opts.actions.forEach((a) => {
      const b = el('button', 'btn btn--' + (a.style || 'dark'), a.label);
      b.type = 'button';
      b.addEventListener('click', async () => {
        if (a.close !== false) hideSheet();
        if (a.onClick) await a.onClick();
      });
      wrap.appendChild(b);
    });
    bodyEl.appendChild(wrap);
  }

  const dismissible = opts.dismissible !== false;
  closeBtn.hidden = !dismissible;
  backdrop.onclick = dismissible ? () => { hideSheet(); if (opts.onDismiss) opts.onDismiss(); } : null;
  closeBtn.onclick = () => { hideSheet(); if (opts.onDismiss) opts.onDismiss(); };

  backdrop.hidden = false;
  sheet.hidden = false;
  requestAnimationFrame(() => { const f = bodyEl.querySelector('button'); if (f) f.focus({ preventScroll: true }); });
  return { setProgress, update(text) { const p = bodyEl.querySelector('.sheet__text'); if (p) p.textContent = text; } };
}

let closing = 0;
export function hideSheet(silent) {
  if (sheet.hidden) return;
  backdrop.onclick = null;
  current = null;
  clearTimeout(closing);
  sheet.classList.add('is-closing');
  backdrop.classList.add('is-closing');
  closing = setTimeout(() => {
    sheet.hidden = true;
    backdrop.hidden = true;
    sheet.classList.remove('is-closing');
    backdrop.classList.remove('is-closing');
  }, 480); // --t-sheet-out: 0.6s less 20%
  if (!silent) document.dispatchEvent(new CustomEvent('sheet:closed'));
}

export function isSheetOpen() { return !sheet.hidden; }

let toastTimer = 0;
let toastOut = 0;
// Words that mean something just worked: the button pressed for it pulses.
const SUCCESS = /^(copied|saved|kept|done|added|restored|downloaded|shared)\b|\b(copied|saved)\b/i;

// Every toast stays long enough to read: three seconds at least, however
// short its caller asked for (some asked for under a second).
export const TOAST_MIN_MS = 3000;

export function toast(msg, ms = TOAST_MIN_MS) {
  ms = Math.max(ms, TOAST_MIN_MS);
  const by = document.activeElement;
  if (SUCCESS.test(msg) && by && by !== document.body && by.matches('button, [role="button"], .btn')) pulse(by);
  clearTimeout(toastTimer); clearTimeout(toastOut);
  toastEl.classList.remove('is-closing');
  toastEl.textContent = msg;
  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.classList.add('is-closing');
    toastOut = setTimeout(() => { toastEl.hidden = true; toastEl.classList.remove('is-closing'); }, 280);
  }, ms);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden && current && current.dismissible !== false) hideSheet();
});
