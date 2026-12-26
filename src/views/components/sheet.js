// Bottom sheets (modals) and the toast.
import { report } from "../../models/problems.js";
import { TOAST_MAX, asSheet } from '../../utils/long-message.js';
import { pulse } from '../../utils/motion.js';

const backdrop = document.getElementById('sheet-backdrop');
const sheet = document.getElementById('sheet');
const titleEl = document.getElementById('sheet-title');
const bodyEl = document.getElementById('sheet-body');
const closeBtn = document.getElementById('sheet-close');
const toastEl = document.getElementById('toast');

let current = null;
let returnFocus = null;
const background = new Map();
function containFocus() {
  for (const child of document.body.children) {
    if (child === sheet || child === backdrop || child === toastEl || child.contains(sheet)) continue;
    if (!background.has(child)) background.set(child, child.hasAttribute('inert'));
    child.setAttribute('inert', '');
  }
}
function releaseFocus() {
  for (const [child, wasInert] of background) if (!wasInert) child.removeAttribute('inert');
  background.clear();
  if (returnFocus?.isConnected && !returnFocus.closest('[inert]')) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}
function focusables() {
  return [...sheet.querySelectorAll('button, a[href], input, textarea, select, [tabindex]')].filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
}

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
 *   className: '',             // one more class on the sheet, for a layout of its own
 *   content: Node,             // optional rich body, after the text
 *   progress: false,           // adds a progress bar; returns setProgress(0..1)
 *   dismissible: true,         // X and backdrop close it
 *   actions: [{ label, style: 'dark'|'outline'|'white'|'ghost'|'outline-danger', onClick, close: true }]
 * })
 */
export function showSheet(opts) {
  if (current) hideSheet(true);
  returnFocus = document.activeElement;
  clearTimeout(closing);
  sheet.classList.remove('is-closing');
  backdrop.classList.remove('is-closing');
  current = opts;
  const toneClass = opts.tone === 'danger' ? ' sheet--danger' : opts.tone === 'dark' ? ' sheet--dark' : '';
  sheet.className = 'sheet' + toneClass + (opts.className ? ' ' + opts.className : '');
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
        if (b.disabled) return;
        b.disabled = true;
        if (a.close !== false) hideSheet(false, true);
        try { if (a.onClick) await a.onClick(); }
        catch (e) { report("A button's action did not finish", e, { part: "App" }); toast('Could not finish. Please try again.'); }
        finally { b.disabled = false; }
      });
      wrap.appendChild(b);
    });
    bodyEl.appendChild(wrap);
  }

  const dismissible = opts.dismissible !== false;
  closeBtn.hidden = !dismissible;
  backdrop.onclick = dismissible ? () => hideSheet() : null;
  closeBtn.onclick = () => hideSheet();

  backdrop.hidden = false;
  sheet.hidden = false;
  containFocus();
  requestAnimationFrame(() => { if (current === opts) (focusables()[0] || sheet).focus({ preventScroll: true }); });
  return { setProgress, update(text) { const p = bodyEl.querySelector('.sheet__text'); if (p) p.textContent = text; } };
}

let closing = 0;
export function hideSheet(silent, action = false) {
  if (sheet.hidden) return;
  backdrop.onclick = null;
  const previous = current;
  current = null;
  releaseFocus();
  // `silent`: closed by the app (another sheet, a change of page), not by the person.
  if (!action) previous?.onDismiss?.({ silent: !!silent });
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

/**
 * A message that is too long for a toast, or asks for something: a title, a
 * line or two, and one main button that says what it does.
 *   tell({ title, text, cta: 'Try again', onCta, other: 'Close', onOther, onClose })
 * With no `cta` there is one button, Got it. A sheet that is open is never
 * taken away: this one waits until it closes.
 */
export function tell(opts) {
  if (current) { document.addEventListener('sheet:closed', () => tell(opts), { once: true }); return; }
  const { title, text, cta = 'Got it', onCta, other, onOther, onClose } = opts;
  showSheet({
    title, text, onDismiss: onClose,
    actions: [
      { label: cta, style: 'dark', onClick: onCta },
      ...(other ? [{ label: other, style: 'white', onClick: onOther || onClose }] : []),
    ],
  });
}

let toastTimer = 0;
let toastOut = 0;
// Words that mean something just worked: the button pressed for it pulses.
const SUCCESS = /^(copied|saved|kept|done|added|restored|downloaded|shared)\b|\b(copied|saved)\b/i;

// Every toast stays long enough to read: three seconds at least, however
// short its caller asked for (some asked for under a second).
export const TOAST_MIN_MS = 3000;
// One with a button stays longer: it has to be read, chosen and reached.
const TOAST_ACTION_MS = 9000;

/** `action`: { label, onClick }, a button at the toast's end (Undo). Pointing at it or focusing it keeps the toast. */

export function toast(msg, ms = TOAST_MIN_MS, action = null) {
  if (!action && !current && String(msg).length > TOAST_MAX) {
    // Too much to read before it goes (an error's own words, say): a sheet waits for the person.
    tell(asSheet(String(msg)));
    return;
  }
  ms = Math.max(ms, action ? TOAST_ACTION_MS : TOAST_MIN_MS);
  const by = document.activeElement;
  if (SUCCESS.test(msg) && by && by !== document.body && by.matches('button, [role="button"], .btn')) pulse(by);
  clearTimeout(toastTimer); clearTimeout(toastOut);
  toastEl.classList.remove('is-closing');
  toastEl.textContent = msg;
  toastEl.classList.toggle('toast--action', !!action);
  toastEl.onpointerenter = toastEl.onpointerleave = null;
  const close = () => {
    toastEl.classList.add('is-closing');
    toastOut = setTimeout(() => { toastEl.hidden = true; toastEl.classList.remove('is-closing'); }, 280);
  };
  const run = () => { clearTimeout(toastTimer); toastTimer = setTimeout(close, ms); };
  if (action) {
    const b = el('button', 'toast__go', action.label);
    b.type = 'button';
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      clearTimeout(toastTimer);
      close();
      try { await action.onClick(); }
      catch (e) { report("A button's action did not finish", e, { part: "App" }); toast((e && e.message) || 'Could not finish. Please try again.', 5000); }
    });
    toastEl.append(b);
    toastEl.onpointerenter = () => clearTimeout(toastTimer);
    toastEl.onpointerleave = () => { if (!b.disabled) run(); };
    b.onfocus = () => clearTimeout(toastTimer);
    b.onblur = () => { if (!b.disabled && b.isConnected) run(); };
  }
  toastEl.hidden = false;
  run();
}

document.addEventListener('keydown', (e) => {
  if (!current || sheet.hidden) return;
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopImmediatePropagation();
    if (current.dismissible !== false) hideSheet();
  }
  if (e.key === 'Tab') {
    const items = focusables();
    const first = items[0] || sheet, last = items.at(-1) || sheet;
    if (!items.length || !sheet.contains(document.activeElement) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
      e.preventDefault(); (e.shiftKey ? last : first).focus();
    }
  }
}, true);
