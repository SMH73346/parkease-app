import { ico } from './icons.js';
export { ico };

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rs = n => 'Rs ' + Math.round(n || 0).toLocaleString('en-PK');
export const $ = (sel, root = document) => root.querySelector(sel);

const pad = n => String(n).padStart(2, '0');
export const hm = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function dayLabel(ms) {
  const d = new Date(ms), t = new Date();
  const diff = Math.round((new Date(d.toDateString()) - new Date(t.toDateString())) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
export const when = ms => `${dayLabel(ms)}, ${hm(ms)}`;
export const dateInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const timeInput = ms => hm(ms);
export const fromInputs = (date, time) => new Date(`${date}T${time}`).getTime();
export const mins = m => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
export const ago = ms => { const m = Math.round((Date.now() - ms) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : dayLabel(ms); };

let toastTimer;
export function toast(msg, kind = '') {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), kind === 'error' ? 5000 : 3000);
}

// Bottom sheet. Returns the sheet element; resolves `closed` when dismissed.
export function sheet(html, { onClose } = {}) {
  closeSheet();
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) closeSheet(); });
  bg._onClose = onClose;
  document.body.append(bg);
  bg.querySelector('input,select,textarea,button:not([data-close])')?.focus({ preventScroll: true });
  return bg.firstElementChild;
}
export function closeSheet() {
  const bg = document.querySelector('.sheet-bg');
  if (!bg) return false;
  bg.remove();
  bg._onClose?.();
  return true;
}

export function confirmSheet({ title, body = '', ok = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    let done = false;
    const el = sheet(`<h2>${esc(title)}</h2><div class="mt sm">${body}</div>
      <div class="row mt"><button class="btn grow" data-close>Back</button><button class="btn grow ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`,
      { onClose: () => { if (!done) resolve(false); } });
    el.querySelector('[data-ok]').onclick = () => { done = true; closeSheet(); resolve(true); };
  });
}

// Runs an async action from a button: disables it, shows errors as a toast.
export async function busy(btn, fn) {
  if (btn?.disabled) return;
  const label = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = 'Please wait…'; }
  try { return await fn(); }
  catch (e) { toast(e.message || 'Something went wrong.', 'error'); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = label; } }
}

export const kv = rows => rows.filter(Boolean).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span class="b">${v}</span></div>`).join('');

const STATUS = {
  confirmed: ['Upcoming', 'blue'], active: ['Parked now', 'green'], completed: ['Completed', 'gray'], cancelled: ['Cancelled', 'red'],
  pending: ['Waiting for approval', 'amber'], approved: ['Approved', 'green'], rejected: ['Rejected', 'red'],
  open: ['Open', 'red'], 'in-progress': ['In progress', 'amber'], resolved: ['Resolved', 'green'],
  suspended: ['Suspended', 'red'],
};
export const badge = s => { const [t, c] = STATUS[s] || [s, 'gray']; return `<span class="badge ${c}">${esc(t)}</span>`; };
export const freeClass = (free, total) => free === 0 ? 'none' : free <= Math.max(2, total * 0.1) ? 'few' : '';
