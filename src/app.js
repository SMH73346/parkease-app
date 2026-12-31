import { api, login, register, logout, setLoggedOutHandler, token, serverUrl, store, DEFAULT_SERVER, offline } from './api.js';
import { esc, ico, toast, sheet, closeSheet, busy, confirmSheet, ago, $ } from './ui.js';
import { driverRoutes } from './driver.js';
import { staffRoutes, staffSection } from './staff.js';
import { setupReminders, syncReminders } from './notify.js';
import { lang, setLang } from './i18n.js';
import { maybeTour, showTour } from './tour.js';
import { reportRoutes } from './reports.js';

export const state = { me: null, favorites: [], unread: 0, rev: 0 };

const TABS = {
  driver: [['find', 'Find', 'search'], ['map', 'Map', 'map'], ['bookings', 'Bookings', 'ticket'], ['account', 'Account', 'user']],
  owner: [['dash', 'Home', 'dashboard'], ['lots', 'Lots', 'building'], ['lot-bookings', 'Bookings', 'ticket'], ['scan', 'Scan', 'qr'], ['account', 'Account', 'user']],
  staff: [['scan', 'Scan', 'qr'], ['lot-bookings', 'Bookings', 'ticket'], ['account', 'Account', 'user']],
  admin: [['dash', 'Home', 'dashboard'], ['approvals', 'Approvals', 'checkCircle'], ['users', 'Users', 'users'], ['issues', 'Issues', 'flag'], ['account', 'Account', 'user']],
};

const routes = { ...driverRoutes, ...staffRoutes, ...reportRoutes, account: accountScreen, help: helpScreen, notifications: notificationsScreen };

const app = document.getElementById('app');

// ------------------------------------------------------------ navigation
export function go(path) { location.hash = '#/' + path; }
const current = () => (location.hash.replace(/^#\/?/, '') || '').split('/');

let renderSeq = 0;
export async function render({ quiet = false } = {}) {
  if (!state.me) return renderAuth();
  const [name, ...params] = current();
  const tabs = TABS[state.me.role];
  const route = routes[name] && (routes[name].roles || [state.me.role]).includes(state.me.role) ? name : tabs[0][0];
  if (route !== name) return go(tabs[0][0]);
  const seq = ++renderSeq;
  const scroll = quiet ? window.scrollY : 0;
  if (!quiet) shell(route, '<div class="empty">Loading…</div>');
  try {
    const screen = await routes[route](params.map(decodeURIComponent));
    if (seq !== renderSeq) return; // user moved on while this was loading
    shell(route, screen.html, screen);
    screen.after?.($('.page'));
    window.scrollTo(0, scroll);
    if (!quiet && !document.querySelector('.sheet-bg')) maybeTour(state.me.role);
  } catch (e) {
    if (seq !== renderSeq || !state.me) return;
    console.error(e);
    shell(route, `<div class="empty"><p>${esc(e.message)}</p><button class="btn mt" data-retry>${ico('refresh')} Try again</button></div>`, { title: 'Problem' });
    $('[data-retry]').onclick = () => render();
  }
}

function shell(route, html, { title = '', back = false, actions = '' } = {}) {
  const tabs = TABS[state.me.role];
  const tabName = tabs.some(t => t[0] === route) ? route : null;
  app.innerHTML = `
    <header class="topbar">
      ${back ? `<button class="icon-btn plain" aria-label="Back" data-back>${ico('arrowLeft', 22)}</button>` : ''}
      <h1>${esc(title)}</h1>${actions}
      <button class="icon-btn plain" aria-label="Notifications${state.unread ? `, ${state.unread} unread` : ''}" data-go="notifications" style="position:relative">${ico('bell', 22)}${state.unread ? `<span class="dot" style="top:4px;right:2px;margin:0">${state.unread}</span>` : ''}</button>
    </header>
    ${offline ? '<div class="page" style="padding-bottom:0"><div class="banner">Offline. Showing what was saved on this phone.</div></div>' : ''}
    <main class="page">${html}</main>
    <nav class="tabs" aria-label="Main"><div class="tabs-in">${tabs.map(([r, label, icon]) =>
      `<button class="tab" data-go="${r}" ${r === tabName ? 'aria-current="page"' : ''}>${ico(icon, 22)}${label}</button>`).join('')}</div></nav>`;
  $('[data-back]')?.addEventListener('click', () => history.length > 1 ? history.back() : go(tabs[0][0]));
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-go]');
  if (el) { e.preventDefault(); go(el.dataset.go); }
});
// Moving to another screen closes an open sheet, except the first-time tutorial.
window.addEventListener('hashchange', () => { if (!document.querySelector('.sheet-bg [data-tour-body]')) closeSheet(); render(); });

// Android back button: close a sheet first, then go back, then leave the app.
document.addEventListener('backbutton-capacitor', () => {
  if (closeSheet()) return;
  const first = state.me && TABS[state.me.role][0][0];
  if (!state.me || current()[0] === first || !current()[0]) window.Capacitor?.Plugins?.App?.exitApp();
  else history.back();
});

// ------------------------------------------------------------ live refresh
async function loadMe() {
  const d = await api('/api/me');
  state.me = d.user; state.favorites = d.favorites; state.unread = d.unread;
  refreshReminders();
}

// Reminders live on the phone, so they are rebuilt from the server's bookings whenever something changes.
export function refreshReminders() {
  if (state.me?.role !== 'driver') return;
  api('/api/bookings?scope=now').then(r => syncReminders(r.bookings, lang())).catch(() => {});
}

async function poll() {
  if (!state.me || document.hidden) return;
  try {
    const { rev } = await api('/api/rev');
    if (rev !== state.rev) {
      const first = !state.rev;
      state.rev = rev;
      if (first) return;
      await loadMe();
      // Don't redraw under the user's fingers: skip while a sheet is open or they are typing.
      if (!document.querySelector('.sheet-bg') && !document.activeElement?.matches('input,textarea,select')) render({ quiet: true });
    }
  } catch { /* offline: try again next time */ }
}
setInterval(poll, 5000);
document.addEventListener('visibilitychange', poll);

export async function refreshMe() { await loadMe(); }

// ------------------------------------------------------------ login / sign up
setLoggedOutHandler(msg => { state.me = null; renderAuth(msg || 'Please log in again.'); });

function renderAuth(notice = '', mode = 'login') {
  const signup = mode === 'signup';
  app.innerHTML = `<button class="btn lang-btn" data-auth-lang>${lang() === 'ur' ? 'English' : '<span lang="ur">اردو</span>'}</button><main class="auth">
    <img class="auth-logo" src="icon-512.png" alt="" width="108" height="108" data-logo>
    <h1 class="center">${signup ? 'Create your account' : 'Welcome to SMH ParkEase'}</h1>
    <p class="center muted mt">${signup ? 'Book parking or list your own parking.' : 'Find parking, book your bay, drive easy.'}</p>
    ${notice ? `<div class="banner mt" role="alert">${esc(notice)}</div>` : ''}
    <form class="stack mt" novalidate>
      ${signup ? `
        <div class="seg" role="group" aria-label="I want to">
          <button type="button" data-role="driver" aria-pressed="true">Park my car</button>
          <button type="button" data-role="owner" aria-pressed="false">List my parking</button>
        </div>
        <label class="field"><span>Full name</span><input class="input" name="name" autocomplete="name" required></label>` : ''}
      <label class="field"><span>Email</span><input class="input" name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <label class="field"><span>Password</span><div class="pw"><input class="input" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required style="padding-right:52px">
        <button type="button" class="icon-btn" aria-label="Show password" data-eye>${ico('eye')}</button></div></label>
      ${signup ? `
        <label class="field"><span>Phone (optional)</span><input class="input" name="phone" type="tel" autocomplete="tel" inputmode="tel"></label>
        <label class="field" data-vehicle><span>Car number plate (optional)</span><input class="input" name="vehicle" autocapitalize="characters" placeholder="e.g. LEA-4821"></label>` : ''}
      <button class="btn primary block" type="submit">${signup ? 'Create account' : 'Log in'}</button>
    </form>
    <button class="btn block mt" data-mode style="border:0;background:none;color:var(--blue)">${signup ? 'I already have an account' : 'New here? Create an account'}</button>
    ${signup ? '' : `<div data-demo-box hidden><div class="hr"></div>
      <p class="sm muted center">Try the demo (password demo123)</p>
      <div class="demo mt">
        <button data-demo="demo@parkease.pk">${ico('car', 22)}Driver</button>
        <button data-demo="owner@parkease.pk">${ico('building', 22)}Owner</button>
        <button data-demo="gate@parkease.pk">${ico('qr', 22)}Gate</button>
        <button data-demo="admin@parkease.pk">${ico('shield', 22)}Admin</button>
      </div></div>`}
  </main>`;
  const form = $('form');
  let role = 'driver';
  app.querySelectorAll('[data-role]').forEach(b => b.onclick = () => {
    role = b.dataset.role;
    app.querySelectorAll('[data-role]').forEach(x => x.setAttribute('aria-pressed', x === b));
    $('[data-vehicle]').hidden = role === 'owner';
  });
  $('[data-eye]').onclick = e => {
    const i = form.password, show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  };
  $('[data-mode]').onclick = () => renderAuth('', signup ? 'login' : 'signup');
  $('[data-auth-lang]').onclick = () => { setLang(lang() === 'ur' ? 'en' : 'ur'); renderAuth(notice, mode); };
  // Testers only: tap the logo 7 times to change the server address.
  let taps = 0;
  $('[data-logo]').onclick = () => { if (++taps === 7) { taps = 0; serverSheet(); } };
  // Demo buttons show only while the server is in demo mode (PARKEASE_ALLOW_RESET=1).
  if (!signup) api('/api/rev').then(r => { const box = $('[data-demo-box]'); if (box && r.demo) box.hidden = false; }).catch(() => {});
  const enter = async user => { state.me = user; await loadMe(); toast(`Welcome, ${user.name.split(' ')[0]}!`); go(TABS[user.role][0][0]); render(); };
  form.onsubmit = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    if (!f.email || !f.password || (signup && !f.name)) return toast('Please fill in the required fields.', 'error');
    busy(form.querySelector('[type=submit]'), async () => enter(signup ? await register({ ...f, role }) : await login(f.email.trim(), f.password)));
  };
  app.querySelectorAll('[data-demo]').forEach(b => b.onclick = () => busy(b, async () => enter(await login(b.dataset.demo, 'demo123'))));
}

function serverSheet() {
  const el = sheet(`<h2>Server address</h2>
    <p class="sm muted mt">All phones must use the same server to see the same parking data.</p>
    <label class="field mt"><span>Address</span><input class="input" name="url" value="${esc(serverUrl())}" inputmode="url" autocapitalize="none"></label>
    <div class="row mt"><button class="btn grow" data-reset>Use default</button><button class="btn primary grow" data-save>Save</button></div>`);
  const save = url => busy(el.querySelector('[data-save]'), async () => {
    const res = await fetch(url.replace(/\/+$/, '') + '/api/rev').catch(() => null);
    if (!res?.ok) throw new Error("That server didn't answer. Check the address.");
    store.set('pe_server', url === DEFAULT_SERVER ? null : url);
    closeSheet(); toast('Server saved.'); state.me ? render() : renderAuth();
  });
  el.querySelector('[data-save]').onclick = () => save(el.querySelector('input').value.trim());
  el.querySelector('[data-reset]').onclick = () => save(DEFAULT_SERVER);
}

// ------------------------------------------------------------ shared screens
async function accountScreen() {
  const u = state.me;
  return {
    title: 'Account',
    html: `
      <div class="card row"><div class="icon-btn" style="background:var(--blue-soft);color:var(--blue);border:0">${ico('user', 24)}</div>
        <div class="grow"><h3 class="ellipsis">${esc(u.name)}</h3><p class="sm muted ellipsis">${esc(u.email)}</p></div>
        <span class="badge">${{ driver: 'Driver', owner: 'Owner', admin: 'Admin', staff: 'Gate staff' }[u.role]}</span></div>
      <form class="card stack mt" data-profile>
        <h3>Your details</h3>
        <label class="field"><span>Name</span><input class="input" name="name" value="${esc(u.name)}" required></label>
        <label class="field"><span>Phone</span><input class="input" name="phone" type="tel" value="${esc(u.phone)}"></label>
        ${u.role === 'driver' ? `<label class="field"><span>Car number plate</span><input class="input" name="vehicle" value="${esc(u.vehicle)}" autocapitalize="characters"></label>` : ''}
        ${u.role === 'owner' ? `<label class="field"><span>Business name</span><input class="input" name="business" value="${esc(u.business)}"></label>` : ''}
        <button class="btn primary block">Save</button>
      </form>
      <div class="card mt list" style="padding:6px 16px">
        ${[['notifications', 'bell', 'Notifications'], ['reports', 'chart', u.role === 'staff' ? "Today's shift report" : 'Reports and export'], ['help', 'info', 'Help: how ParkEase works'], ...(u.role === 'driver' ? [['issues', 'flag', 'My reported problems']] : [])]
          .map(([r, i, t]) => `<button class="row btn block" data-go="${r}" style="border:0;justify-content:flex-start;padding:0">${ico(i)}<span class="grow" style="text-align:left">${t}</span>${ico('chevronRight')}</button>`).join('')}
        <button class="row btn block" data-tour-again style="border:0;justify-content:flex-start;padding:0">${ico('play')}<span class="grow" style="text-align:left">Restart tutorial</span>${ico('chevronRight')}</button>
        <button class="row btn block" data-pw style="border:0;justify-content:flex-start;padding:0">${ico('lock')}<span class="grow" style="text-align:left">Change password</span>${ico('chevronRight')}</button>
        <div class="between" style="min-height:48px">${ico('info')}<span class="grow">Language</span>
          <div class="seg" role="group" aria-label="Language" style="width:170px"><button data-lang="en" aria-pressed="${lang() === 'en'}">English</button><button data-lang="ur" aria-pressed="${lang() === 'ur'}" lang="ur">اردو</button></div></div>
      </div>
      ${u.role === 'owner' ? '<div data-staff></div>' : ''}
      ${u.role === 'admin' ? `<div class="card mt"><h3>Demo tools</h3><p class="sm muted mt">Put all demo users, lots and bookings back as they were. Everyone will have to log in again.</p>
        <button class="btn danger block mt" data-reset>${ico('refresh')} Reset demo data</button></div>` : ''}
      <button class="btn block mt danger" data-logout>${ico('logout')} Log out</button>
      <p class="xs muted center mt">SMH ParkEase 1.4 · All payments are simulated</p>`,
    after(page) {
      page.querySelector('[data-profile]').onsubmit = e => {
        e.preventDefault();
        busy(e.target.querySelector('button'), async () => { await api('/api/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); await loadMe(); toast('Saved.'); render({ quiet: true }); });
      };
      page.querySelector('[data-tour-again]').onclick = () => showTour(u.role);
      page.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { setLang(b.dataset.lang); refreshReminders(); render({ quiet: true }); });
      const staffBox = page.querySelector('[data-staff]');
      if (staffBox) staffSection(staffBox);
      page.querySelector('[data-logout]').onclick = async () => { await logout(); state.me = null; location.hash = ''; renderAuth(); };
      page.querySelector('[data-pw]').onclick = () => {
        const el = sheet(`<h2>Change password</h2><form class="stack mt">
          <label class="field"><span>Current password</span><input class="input" name="currentPassword" type="password" autocomplete="current-password" required></label>
          <label class="field"><span>New password (6+ characters)</span><input class="input" name="password" type="password" autocomplete="new-password" minlength="6" required></label>
          <button class="btn primary block">Change password</button></form>`);
        el.querySelector('form').onsubmit = e => { e.preventDefault(); busy(e.target.querySelector('button'), async () => { await api('/api/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast('Password changed.'); }); };
      };
      page.querySelector('[data-reset]')?.addEventListener('click', async e => {
        const pin = await new Promise(resolve => {
          const el = sheet(`<h2>Reset all demo data?</h2><p class="sm mt">Every booking, lot and account made since the start will be deleted on the server, for everyone. A backup is saved first.</p>
            <label class="field mt"><span>Reset PIN (from the server's WSGI file)</span><input class="input mono" name="pin" inputmode="numeric" autocomplete="off"></label>
            <div class="row mt"><button class="btn grow" data-close>Back</button><button class="btn danger grow" data-ok>Reset</button></div>`, { onClose: () => resolve(null) });
          el.querySelector('[data-ok]').onclick = () => { resolve(el.querySelector('input').value.trim() || null); closeSheet(); };
        });
        if (!pin) return;
        busy(e.target, async () => { await api('/api/admin/reset', { method: 'POST', body: { pin } }); await logout(); state.me = null; location.hash = ''; renderAuth('Demo data restored. Log in again.'); });
      });
    },
  };
}

async function notificationsScreen() {
  const { notifications } = await api('/api/notifications');
  if (state.unread) { api('/api/notifications/read', { method: 'POST' }).then(() => { state.unread = 0; }).catch(() => {}); }
  return {
    title: 'Notifications', back: true,
    html: notifications.length ? `<div class="list">${notifications.map(n => `<div class="card ${n.read ? '' : 'live'}" style="${n.read ? '' : 'border-width:1px'}"><p>${esc(n.text)}</p><p class="xs muted mt">${ago(n.at)}</p></div>`).join('')}</div>`
      : '<div class="empty">No notifications yet.</div>',
  };
}

async function helpScreen() {
  const role = state.me.role;
  const steps = {
    driver: [['search', 'Find', 'Pick a parking. Green number = free bays now.'], ['ticket', 'Book', 'Choose the time and a green bay. Pay Rs 100 advance (simulated).'],
      ['qr', 'Arrive', 'Show your QR pass to the guard. Your bill starts when they scan it.'], ['logout', 'Leave', 'Tap Check out. You pay per 15 minutes; the advance comes off.'],
      ['bell', 'Reminders', 'Your phone reminds you 15 minutes before you arrive, and 10 minutes before your time ends with an Extend button.']],
    owner: [['building', 'Add your parking', 'Lots tab → Add parking. The admin approves it before drivers see it.'], ['qr', 'Scan passes', 'Scan tab → point the camera at the driver\'s QR pass, or type the booking ID.'],
      ['ticket', 'Watch bookings', 'Bookings tab shows every booking at your lots, live.'], ['sliders', 'Set prices', 'Open a lot to change the price, turn smart pricing on, or close it.']],
    admin: [['checkCircle', 'Approve parking', 'New lots from owners wait in Approvals.'], ['users', 'Manage users', 'Suspend an account or change its role.'],
      ['flag', 'Answer issues', 'Problems drivers report arrive in Issues.'], ['refresh', 'Demo reset', 'Account → Demo tools puts the demo data back.']],
    staff: [['qr', 'Scan passes', 'Scan tab → point the camera at the QR pass or monthly pass, then Check in.'], ['car', 'Walk-in cars', 'Scan tab → Walk-in car: pick a free bay and type the plate. The bill runs until check-out.'],
      ['logout', 'Car leaving', 'Bookings tab → open the booking → Check out. Walk-ins pay the bill in cash.'], ['alert', 'Not valid?', 'A red sign means do not let the car in on that pass.']],
  }[role];
  steps.push(['chart', role === 'staff' ? 'Shift report' : 'Reports', role === 'staff' ? "Account → Today's shift report lists every car in and out today. Export it as CSV or PDF."
    : 'Account → Reports and export: pick dates and filters, see the totals, then export a CSV (Excel) or PDF.']);
  return {
    title: 'Help', back: true,
    html: `<div class="list">${steps.map(([i, t, d], n) => `<div class="card row" style="align-items:flex-start"><div class="icon-btn" style="background:var(--blue-soft);color:var(--blue);border:0">${ico(i, 22)}</div>
      <div><h3>${n + 1}. ${t}</h3><p class="sm muted">${d}</p></div></div>`).join('')}</div>
      ${role === 'driver' ? `<div class="card mt"><h3>Fees (demo)</h3><p class="sm mt">Cancel more than 1 hour before: free. Within the hour: Rs 20. Not arrived 30 minutes after the start time: booking cancelled, Rs 50 fee.</p></div>` : ''}
      <p class="sm muted center mt">Colours always come with words: <b>Free</b>, <b>Booked</b>, <b>Taken</b>, <b>Yours</b>.</p>`,
  };
}

// ------------------------------------------------------------ start
export async function start() {
  if (window.Capacitor?.Plugins?.App) window.Capacitor.Plugins.App.addListener('backButton', () => document.dispatchEvent(new Event('backbutton-capacitor')));
  setLang(lang());
  setupReminders({
    onOpen: id => go('booking/' + id),
    onExtend: id => api(`/api/bookings/${id}/extend`, { method: 'POST', body: { hours: 1 } })
      .then(() => { toast('Extended by 1 hour.'); refreshReminders(); render({ quiet: true }); })
      .catch(e => { toast(e.message, 'error'); go('booking/' + id); }),
  }).catch(() => {});
  if (!token()) return renderAuth();
  app.innerHTML = '<div class="empty" style="padding-top:40vh">Loading…</div>';
  try { await loadMe(); } catch (e) { if (!state.me) return renderAuth(e.status === 401 ? '' : e.message); }
  if (state.me) render();
}
