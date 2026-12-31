// Talks to the shared server. Every phone uses the same server, so everyone sees the same data.
export const DEFAULT_SERVER = 'https://smh01.pythonanywhere.com';

const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: app still works online */ } },
};
export { store };

export function serverUrl() {
  const fromLink = new URLSearchParams(location.search).get('server'); // for testing: ?server=http://localhost:5000
  return (fromLink || store.get('pe_server') || DEFAULT_SERVER).replace(/\/+$/, '');
}

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

let onLoggedOut = () => {};
export function setLoggedOutHandler(fn) { onLoggedOut = fn; }
export const token = () => store.get('pe_token');

// GET requests are saved so the last bookings and QR pass can be shown without internet.
const CACHE_PATHS = ['/api/me', '/api/bookings', '/api/notifications'];
export let offline = false;

export async function api(path, { method = 'GET', body, timeout = 20000, text = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const headers = { 'Content-Type': 'application/json' };
  if (token()) headers.Authorization = 'Bearer ' + token();
  let res;
  try {
    res = await fetch(serverUrl() + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
  } catch {
    clearTimeout(timer);
    offline = true;
    const cached = method === 'GET' && CACHE_PATHS.some(p => path.startsWith(p)) && store.get('pe_cache:' + path);
    if (cached) return { ...cached, _offline: true };
    throw new ApiError("Can't reach the server. Check your internet and try again.", 0);
  }
  clearTimeout(timer);
  offline = false;
  if (text && res.ok) return res.text(); // file downloads (CSV reports)
  let data = {};
  try { data = await res.json(); } catch { /* empty or non-JSON reply */ }
  if (res.status === 401 && token()) { store.set('pe_token', null); onLoggedOut(data.error); }
  if (!res.ok) throw new ApiError(data.error || `Server error (${res.status}). Please try again.`, res.status);
  if (method === 'GET' && CACHE_PATHS.some(p => path.startsWith(p))) store.set('pe_cache:' + path, data);
  return data;
}

export async function login(email, password) {
  const d = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  store.set('pe_token', d.token);
  return d.user;
}

export async function register(fields) {
  const d = await api('/api/auth/register', { method: 'POST', body: fields });
  store.set('pe_token', d.token);
  return d.user;
}

export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* already logged out or offline */ }
  store.set('pe_token', null);
  Object.keys(localStorage).filter(k => k.startsWith('pe_cache:')).forEach(k => localStorage.removeItem(k));
}
