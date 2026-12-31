import { api } from './api.js';
import { state, go, render } from './app.js';
import { reportSheet, plateSheet } from './driver.js';
import { esc, ico, rs, hm, when, ago, toast, sheet, closeSheet, busy, confirmSheet, kv, badge, freeClass } from './ui.js';

const O = ['owner'], A = ['admin'], OA = ['owner', 'admin'], OS = ['owner', 'staff'];
const isAdmin = () => state.me.role === 'admin';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const bookingRow = b => `<button class="card" data-go="booking/${b.id}">
  <div class="between"><b class="ellipsis grow">${esc(b.userName || '')} · Bay ${esc(b.stall)}</b>${badge(b.status)}</div>
  <p class="sm muted" style="margin-top:4px">${esc(b.lotName)} · ${when(b.start)}–${hm(b.end)} · ${esc(b.vehicle) || 'no plate'}</p></button>`;

// ------------------------------------------------------------ Home (owner + admin)
async function dash() {
  const [s, { bookings }, { lots }] = await Promise.all([api('/api/admin/stats'), api('/api/bookings?scope=lots'), api('/api/lots?scope=mine')]);
  const today = new Date().toDateString();
  const soon = bookings.filter(b => b.status === 'active' || (b.status === 'confirmed' && new Date(b.start).toDateString() === today)).sort((a, b) => a.start - b.start);
  const max = Math.max(1, ...s.perLot.map(p => p.revenue));
  return {
    title: isAdmin() ? 'Admin' : `Hi, ${state.me.name.split(' ')[0]}`,
    html: `
      ${isAdmin() && (s.pendingLots || s.openIssues) ? `<div class="list">
        ${s.pendingLots ? `<button class="card between" data-go="approvals"><span><b>${s.pendingLots}</b> parking waiting for approval</span>${ico('chevronRight')}</button>` : ''}
        ${s.openIssues ? `<button class="card between" data-go="issues"><span><b>${s.openIssues}</b> open issue${s.openIssues > 1 ? 's' : ''}</span>${ico('chevronRight')}</button>` : ''}</div><div class="mt"></div>` : ''}
      <div class="stats">
        <div class="stat"><span class="xs muted">Parked now</span><b>${s.active}</b></div>
        <div class="stat"><span class="xs muted">Today's arrivals</span><b>${soon.filter(b => b.status === 'confirmed').length}</b></div>
        <div class="stat"><span class="xs muted">Paid, last 30 days</span><b>${rs(s.revenue30)}</b></div>
        <div class="stat"><span class="xs muted">${isAdmin() ? 'Users' : 'Cancelled'}</span><b>${isAdmin() ? s.users : s.cancelled}</b></div>
      </div>
      <button class="card between mt" data-go="reports"><span class="row">${ico('chart')}<span><b>Reports and export</b><br><span class="xs muted">Earnings, bookings and per-parking totals as CSV or PDF</span></span></span>${ico('chevronRight')}</button>
      <h2 class="mt">Bays right now</h2>
      <div class="list mt">${lots.filter(l => l.approval === 'approved').slice(0, isAdmin() ? 10 : 50).map(l => `<button class="card lot" data-go="mylot/${l.id}">
        <div class="lot-free ${freeClass(l.available, l.total)}"><b>${l.available}</b><span class="xs">free</span></div>
        <div class="grow"><h3 class="ellipsis">${esc(l.name)}</h3><p class="sm muted">${l.occupied} taken · ${l.reserved} booked · ${l.total} bays${l.live ? ' · live sensors' : ''}</p></div></button>`).join('') || '<div class="empty">No approved parking yet.</div>'}</div>
      <h2 class="mt">Today</h2>
      <div class="list mt">${soon.length ? soon.slice(0, 8).map(bookingRow).join('') : '<div class="empty">No arrivals today.</div>'}</div>
      <h2 class="mt">Takings per parking (demo)</h2>
      <div class="card mt">${s.perLot.map(p => `<div class="between sm"><span class="ellipsis">${esc(p.name)}</span><b>${rs(p.revenue)}</b></div>
        <div style="background:var(--line);height:8px;border-radius:4px;margin:4px 0 10px" aria-hidden="true"><div style="width:${p.revenue / max * 100}%;height:8px;border-radius:4px;background:var(--blue)"></div></div>`).join('')}</div>`,
  };
}

// ------------------------------------------------------------ Lots (owner)
async function lots() {
  const { lots: mine } = await api('/api/lots?scope=mine');
  return {
    title: 'My parking',
    actions: `<button class="icon-btn plain" aria-label="Add parking" data-add>${ico('plus', 24)}</button>`,
    html: `<div class="list">${mine.map(l => `<button class="card" data-go="mylot/${l.id}">
      <div class="between"><h3 class="ellipsis grow">${esc(l.name)}</h3>${l.approval === 'approved' ? (l.active ? `<span class="badge green">Open</span>` : `<span class="badge gray">Closed</span>`) : badge(l.approval)}</div>
      <p class="sm muted" style="margin-top:4px">${l.total} bays · ${rs(l.price)}/hour${l.smartPricing ? ' · smart pricing' : ''}${l.live ? ' · live sensors' : ''}</p></button>`).join('')
      || '<div class="empty">You have no parking yet.</div>'}</div>
      <button class="btn primary block mt" data-add2>${ico('plus')} Add parking</button>`,
    after(page) { document.querySelector('[data-add]').onclick = page.querySelector('[data-add2]').onclick = () => lotForm(); },
  };
}

function lotForm(l) {
  const v = k => esc(l?.[k] ?? '');
  const el = sheet(`<h2>${l ? 'Edit parking' : 'Add parking'}</h2>
    ${l ? '' : '<p class="sm muted mt">The admin checks new parking before drivers can see it.</p>'}
    <form class="stack mt">
      <label class="field"><span>Name</span><input class="input" name="name" value="${v('name')}" required maxlength="80"></label>
      <div class="row"><label class="field grow"><span>City</span><input class="input" name="city" value="${v('city')}" placeholder="e.g. Peshawar" required></label>
        <label class="field grow"><span>Area</span><input class="input" name="area" value="${v('area')}" placeholder="e.g. Hayatabad"></label></div>
      <label class="field"><span>Full address</span><input class="input" name="address" value="${v('address')}" required></label>
      <div class="row"><label class="field grow"><span>Price per hour (Rs)</span><input class="input" name="price" type="number" inputmode="numeric" min="10" max="5000" value="${l?.price ?? 100}" required></label>
        ${l ? '' : `<label class="field grow"><span>Number of bays</span><input class="input" name="stalls" type="number" inputmode="numeric" min="1" max="200" value="20" required></label>`}</div>
      <div class="row"><label class="field grow"><span>Latitude</span><input class="input" name="lat" inputmode="decimal" value="${l?.lat ?? ''}" required></label>
        <label class="field grow"><span>Longitude</span><input class="input" name="lng" inputmode="decimal" value="${l?.lng ?? ''}" required></label></div>
      <button type="button" class="btn block" data-here>${ico('locate')} Use my current location</button>
      <label class="field"><span>Opening hours</span><input class="input" name="hoursLabel" value="${v('hoursLabel') || 'Open 24 hours'}"></label>
      <label class="field"><span>Phone for drivers</span><input class="input" name="contact" type="tel" value="${v('contact') || esc(state.me.phone)}"></label>
      <label class="field"><span>Note for drivers (gate, entrance)</span><textarea class="input" name="gateNote" maxlength="200">${v('gateNote')}</textarea></label>
      <label class="row"><input type="checkbox" name="ev" ${l?.ev ? 'checked' : ''} style="width:22px;height:22px"> EV charging</label>
      <label class="row"><input type="checkbox" name="accessible" ${l?.accessible ? 'checked' : ''} style="width:22px;height:22px"> Accessible bays</label>
      <button class="btn primary block">${l ? 'Save changes' : 'Send for approval'}</button>
    </form>`);
  const form = el.querySelector('form');
  el.querySelector('[data-here]').onclick = () => navigator.geolocation?.getCurrentPosition(p => {
    form.lat.value = p.coords.latitude.toFixed(5); form.lng.value = p.coords.longitude.toFixed(5);
  }, () => toast("Couldn't get your location.", 'error'), { timeout: 10000 });
  form.onsubmit = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const body = { ...f, ev: !!f.ev, accessible: !!f.accessible, price: +f.price, lat: +f.lat, lng: +f.lng, ...(l ? {} : { stalls: +f.stalls }), open24: /24/.test(f.hoursLabel) };
    if (!body.name || !body.address || isNaN(body.lat) || isNaN(body.lng)) return toast('Fill in the name, address and location.', 'error');
    busy(form.querySelector('.primary'), async () => {
      await api(l ? `/api/lots/${l.id}` : '/api/lots', { method: l ? 'PATCH' : 'POST', body });
      closeSheet(); toast(l ? 'Saved.' : 'Sent to the admin for approval.'); render({ quiet: true });
    });
  };
}

async function mylot([id]) {
  const { lot: l } = await api('/api/lots/' + encodeURIComponent(id));
  const label = { available: 'Free', reserved: 'Booked', occupied: 'Taken' };
  return {
    title: l.name, back: true,
    actions: l.ownerId === state.me.id || isAdmin() ? `<button class="icon-btn plain" aria-label="Edit parking" data-edit>${ico('edit', 22)}</button>` : '',
    html: `
      ${l.approval !== 'approved' ? `<div class="banner">${l.approval === 'pending' ? 'Waiting for the admin to approve. Drivers can\'t see it yet.' : 'The admin rejected this parking.'}</div><div class="mt"></div>` : ''}
      <div class="stats">
        <div class="stat"><span class="xs muted">Free now</span><b>${l.available}</b></div>
        <div class="stat"><span class="xs muted">Taken / booked</span><b>${l.occupied} / ${l.reserved}</b></div></div>
      <div class="card mt stack">
        <label class="between"><span><b>Open for bookings</b><br><span class="sm muted">Turn off to stop new bookings.</span></span>
          <input type="checkbox" data-toggle="active" ${l.active ? 'checked' : ''} style="width:26px;height:26px"></label>
        <label class="between"><span><b>Smart pricing</b><br><span class="sm muted">Peak 8–10 & 17–20 +25%, weekend +10%, night −20%.</span></span>
          <input type="checkbox" data-toggle="smartPricing" ${l.smartPricing ? 'checked' : ''} style="width:26px;height:26px"></label>
        <div class="between"><span><b>${rs(l.price)}/hour</b>${l.priceNow !== l.price ? ` <span class="sm muted">(${rs(l.priceNow)} right now)</span>` : ''}</span><button class="btn" data-price>Change</button></div>
      </div>
      <h2 class="mt">Bays</h2>
      <p class="sm muted mt" style="margin-top:4px">${l.live ? 'Set by the ESP32 sensors. Tap a free bay to add a walk-in car.' : 'Tap a free bay to add a walk-in car (the bill starts now), or a taken bay to mark it free again.'}</p>
      <div class="bays mt">${l.stalls.map(s => `<button class="bay ${s.state}" data-bay="${esc(s.num)}" data-state="${s.state}" style="cursor:pointer"
        aria-label="Bay ${esc(s.num)}, ${label[s.state]}">${esc(s.num)}<small>${label[s.state]}</small></button>`).join('')}</div>
      <h2 class="mt">Busy hours</h2><p class="sm muted" style="margin-top:4px">Average share of bays in use, last 4 weeks.</p>
      <div class="card mt" data-heat><p class="sm muted">Loading…</p></div>`,
    after(page) {
      document.querySelector('[data-edit]')?.addEventListener('click', () => lotForm(l));
      page.querySelectorAll('[data-toggle]').forEach(t => t.onchange = () => busy(null, async () => {
        await api('/api/lots/' + l.id, { method: 'PATCH', body: { [t.dataset.toggle]: t.checked } }); toast('Saved.'); render({ quiet: true });
      }));
      page.querySelector('[data-price]').onclick = () => {
        const el = sheet(`<h2>Price per hour</h2><label class="field mt"><span>Rupees</span><input class="input" type="number" inputmode="numeric" min="10" max="5000" value="${l.price}"></label>
          <p class="xs muted mt">Existing bookings keep their price.</p><button class="btn primary block mt">Save</button>`);
        el.querySelector('.primary').onclick = e => busy(e.currentTarget, async () => { await api('/api/lots/' + l.id, { method: 'PATCH', body: { price: +el.querySelector('input').value } }); closeSheet(); toast('Price saved.'); render({ quiet: true }); });
      };
      page.querySelectorAll('[data-bay]').forEach(b => b.onclick = async () => {
        if (b.dataset.state === 'reserved') return toast('This bay is booked. Use Scan when the car arrives.');
        if (b.dataset.state === 'available') return walkinSheet(l.id, b.dataset.bay);
        if (l.live) return toast('The sensors set this bay. It frees itself when the car leaves.');
        if (!await confirmSheet({ title: `Bay ${b.dataset.bay}`, body: 'Mark this bay as free again? Only if no car is there.', ok: 'Mark free' })) return;
        busy(null, async () => { await api(`/api/lots/${l.id}/stalls/${encodeURIComponent(b.dataset.bay)}`, { method: 'POST', body: { state: 'available' } }); render({ quiet: true }); });
      });
      api(`/api/lots/${l.id}/occupancy`).then(o => heatmap(page.querySelector('[data-heat]'), o)).catch(e => { page.querySelector('[data-heat]').innerHTML = `<p class="sm muted">${esc(e.message)}</p>`; });
    },
  };
}

// Busy hours: one row per weekday, one cell per hour, darker = fuller. Numbers on hover/long-press and in the summary line.
function heatmap(box, o) {
  const hours = [6, 8, 10, 12, 14, 16, 18, 20, 22];
  const cell = v => `background:rgba(20,99,255,${0.08 + v * 0.92})`;
  box.innerHTML = `<p class="sm"><b>Busiest: ${DAYS[o.busiest.day]} ${String(o.busiest.hour).padStart(2, '0')}:00</b>, about ${Math.round(o.busiest.share * 100)}% of ${o.bays} bays in use.</p>
    <div style="display:grid;grid-template-columns:34px repeat(24,1fr);gap:2px;margin-top:10px;font-size:10px" role="img" aria-label="Busy hours by weekday">
      <span></span>${Array.from({ length: 24 }, (_, h) => `<span class="muted" style="text-align:center">${hours.includes(h) ? h : ''}</span>`).join('')}
      ${o.grid.map((row, d) => `<span class="muted">${DAYS[d]}</span>${row.map((v, h) => `<span title="${DAYS[d]} ${h}:00 · ${Math.round(v * 100)}%" style="height:18px;border-radius:3px;${cell(v)}"></span>`).join('')}`).join('')}
    </div>
    <div class="row xs muted" style="margin-top:8px;gap:6px">Quiet <span style="width:60px;height:8px;border-radius:4px;background:linear-gradient(90deg,rgba(20,99,255,.08),#1463FF)"></span> Full</div>
    <p class="xs muted mt">Tip: turn on smart pricing to charge more at your busiest hours.</p>`;
}

// Walk-in: a car without a booking. Pick the parking and a free bay, type the plate; the bill runs until check-out (cash).
export async function walkinSheet(lotId, bay) {
  const { lots: mine } = await api('/api/lots?scope=mine');
  const open = mine.filter(l => l.approval === 'approved');
  if (!open.length) return toast('No approved parking yet.', 'error');
  lotId = lotId || open[0].id;
  const el = sheet(`<h2>Walk-in car</h2><p class="sm muted mt">For a car without a booking. The bill starts now and is paid in cash at check-out.</p>
    <label class="field mt"><span>Parking</span><select class="input" data-lot>${open.map(l => `<option value="${l.id}" ${l.id === lotId ? 'selected' : ''}>${esc(l.name)} (${l.available} free)</option>`).join('')}</select></label>
    <label class="field mt"><span>Bay</span><select class="input" data-bay><option>Loading…</option></select></label>
    <label class="field mt"><span>Number plate</span><input class="input mono" name="plate" autocapitalize="characters" placeholder="e.g. PSH-2214"></label>
    <button class="btn green block mt" data-ok>Start parking</button>`);
  const bays = el.querySelector('[data-bay]');
  const load = async id => {
    const { lot } = await api('/api/lots/' + encodeURIComponent(id));
    const free = lot.stalls.filter(s => s.state === 'available');
    bays.innerHTML = free.length ? free.map(s => `<option ${s.num === bay ? 'selected' : ''}>${esc(s.num)}</option>`).join('') : '<option value="">No free bay</option>';
  };
  load(lotId).catch(e => toast(e.message, 'error'));
  el.querySelector('[data-lot]').onchange = e => { bay = null; load(e.target.value); };
  el.querySelector('[data-ok]').onclick = e => busy(e.currentTarget, async () => {
    if (!bays.value) throw new Error('No free bay at this parking.');
    const { booking } = await api('/api/walkins', { method: 'POST', body: { lotId: el.querySelector('[data-lot]').value, stall: bays.value, plate: el.querySelector('[name=plate]').value } });
    closeSheet(); toast(`${booking.vehicle} parked in bay ${booking.stall}. Bill started.`); render({ quiet: true });
  });
}

// Owner's gate staff, shown on the owner's Account screen.
export async function staffSection(box) {
  const { staff } = await api('/api/staff');
  box.innerHTML = `<div class="card mt"><div class="between"><h3>Gate staff</h3><button class="btn" data-add-staff>${ico('plus')} Add</button></div>
    <p class="sm muted" style="margin-top:4px">Guards get their own login. They can scan passes, check cars in and out and add walk-ins, but can't see takings or change prices.</p>
    <div class="list mt">${staff.length ? staff.map(u => `<div class="between"><div class="grow"><b>${esc(u.name)}</b> ${u.status !== 'active' ? badge(u.status) : ''}<p class="sm muted ellipsis">${esc(u.email)}</p></div>
      <button class="btn ${u.status === 'active' ? 'danger' : ''}" data-st="${u.id}" data-to="${u.status === 'active' ? 'suspended' : 'active'}">${u.status === 'active' ? 'Remove access' : 'Give access'}</button></div>`).join('')
      : '<p class="sm muted">No gate staff yet.</p>'}</div></div>`;
  box.querySelectorAll('[data-st]').forEach(b => b.onclick = () => busy(b, async () => {
    await api('/api/staff/' + b.dataset.st, { method: 'PATCH', body: { status: b.dataset.to } }); toast('Saved.'); staffSection(box);
  }));
  box.querySelector('[data-add-staff]').onclick = () => {
    const el = sheet(`<h2>Add gate staff</h2><form class="stack mt">
      <label class="field"><span>Name</span><input class="input" name="name" required></label>
      <label class="field"><span>Email (their login)</span><input class="input" name="email" type="email" inputmode="email" required></label>
      <label class="field"><span>Password (6+ characters, tell them in person)</span><input class="input" name="password" type="text" minlength="6" required></label>
      <button class="btn primary block">Create login</button></form>`);
    el.querySelector('form').onsubmit = e => { e.preventDefault(); busy(e.target.querySelector('button'), async () => {
      await api('/api/staff', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast('Gate staff login created.'); staffSection(box); }); };
  };
}

// ------------------------------------------------------------ Bookings at my lots
let bFilter = 'today';
async function lotBookings() {
  if (bFilter === 'passes') return lotPasses();
  const { bookings } = await api('/api/bookings?scope=lots');
  const today = new Date().toDateString();
  const groups = {
    today: bookings.filter(b => b.status === 'active' || (b.status === 'confirmed' && new Date(b.start).toDateString() === today)),
    upcoming: bookings.filter(b => b.status === 'confirmed'),
    past: bookings.filter(b => b.status === 'completed' || b.status === 'cancelled'),
  };
  const shown = groups[bFilter].sort((a, b) => bFilter === 'past' ? b.start - a.start : a.start - b.start);
  return {
    title: 'Bookings',
    html: `${lotSeg(groups)}
      <div class="list mt">${shown.length ? shown.slice(0, 100).map(bookingRow).join('') : '<div class="empty">Nothing here.</div>'}</div>`,
    after(page) { bindLotSeg(page); },
  };
}

const lotSeg = (groups = {}) => `<div class="seg" role="group">${[['today', 'Today'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['passes', 'Passes']].map(([k, t]) =>
  `<button data-t="${k}" aria-pressed="${bFilter === k}">${t}${groups[k] ? ` (${groups[k].length})` : ''}</button>`).join('')}</div>`;
const bindLotSeg = page => page.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { bFilter = b.dataset.t; render({ quiet: true }); });

async function lotPasses() {
  const { passes } = await api('/api/passes');
  return {
    title: 'Bookings',
    html: `${lotSeg()}<div class="list mt">${passes.length ? passes.map(p => `<div class="card">
      <div class="between"><b class="ellipsis grow">${esc(p.userName)} · ${esc(p.plate)}</b>${p.valid ? `<span class="badge green">${p.daysLeft} days left</span>` : '<span class="badge gray">Expired</span>'}</div>
      <p class="sm muted" style="margin-top:4px">${esc(p.lotName)} · ${rs(p.price)} · used ${p.uses} time${p.uses === 1 ? '' : 's'}${p.lastUsed ? `, last ${ago(p.lastUsed)}` : ''}</p></div>`).join('')
      : '<div class="empty">No monthly passes yet.</div>'}</div>`,
    after: bindLotSeg,
  };
}

// ------------------------------------------------------------ Scan QR pass
let stream = null;
const stopCamera = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
window.addEventListener('hashchange', stopCamera);

// A scanned pass is {"t":"parkease","id":"PK-…","s":"<signature>"}; a typed booking number has no signature.
function passFrom(text) {
  try { const o = JSON.parse(text); if (o && o.id) return { id: String(o.id), sig: o.s ? String(o.s) : '', monthly: o.t === 'parkease-pass' }; } catch { /* typed booking number */ }
  return { id: String(text).trim().toUpperCase(), sig: '' };
}

// Monthly pass: check it, then give the car a free bay so the bay counts stay right.
async function showMonthly(id, sig) {
  try {
    const url = `/api/passes/${encodeURIComponent(id)}/scan`;
    const { pass: p } = await api(url, { method: 'POST', body: { sig } });
    const free = p.valid ? (await api('/api/lots/' + encodeURIComponent(p.lotId))).lot.stalls.filter(s => s.state === 'available') : [];
    const el = sheet(`<div class="center" style="color:${p.valid ? 'var(--green)' : 'var(--red)'}">${ico(p.valid ? 'checkCircle' : 'alert', 44)}</div>
      <h2 class="center">${p.valid ? 'Valid monthly pass' : 'Monthly pass expired'}</h2>
      <div class="mt">${kv([['Driver', esc(p.userName || '')], ['Parking', esc(p.lotName)], ['Car', esc(p.plate)], ['Valid until', when(p.end)], ['Used', `${p.uses} times`]])}</div>
      ${p.valid ? (free.length ? `<label class="field mt"><span>Bay for this car</span><select class="input" data-bay>${free.map(s => `<option>${esc(s.num)}</option>`).join('')}</select></label>
        <p class="sm mt">Check the plate, then let the car in.</p><button class="btn green block mt" data-in>Let in and open gate</button>`
        : '<p class="sm mt center">No free bay right now. Ask the driver to wait.</p>')
        : '<p class="sm mt center">Do not let this car in on this pass.</p>'}
      <button class="btn block mt" data-close>Scan another</button>`, { onClose: () => render({ quiet: true }) });
    el.querySelector('[data-in]')?.addEventListener('click', e => busy(e.currentTarget, async () => {
      const { booking } = await api(url, { method: 'POST', body: { sig, stall: el.querySelector('[data-bay]').value } });
      closeSheet(); toast(`${booking.vehicle} parked in bay ${booking.stall} on the monthly pass.`);
    }));
  } catch (e) { toast(e.message, 'error'); }
}

async function showScanned(raw) {
  const { id, sig, monthly } = passFrom(raw);
  if (monthly) return showMonthly(id, sig);
  try {
    const { booking: b } = await api('/api/bookings/' + encodeURIComponent(id));
    const ok = b.status === 'confirmed';
    const el = sheet(`<div class="center" style="color:${ok ? 'var(--green)' : 'var(--red)'}">${ico(ok ? 'checkCircle' : 'alert', 44)}</div>
      <h2 class="center">${ok ? 'Valid pass' : b.status === 'active' ? 'Already checked in' : b.status === 'cancelled' ? 'Booking cancelled' : 'Booking finished'}</h2>
      <div class="mt">${kv([['Driver', esc(b.userName || '')], ['Parking', esc(b.lotName)], ['Bay', esc(b.stall)], ['Time', `${when(b.start)}–${hm(b.end)}`], ['Car', esc(b.vehicle) || '—'], ['Booking', `<span class="mono">${esc(b.id)}</span>`]])}</div>
      ${ok ? (sig ? '<button class="btn green block mt" data-in>Check in and open gate</button>'
        : `<p class="sm mt center">Typed booking number: check the car's plate before letting it in.</p><button class="btn green block mt" data-plate>Check the plate</button>`)
        : '<p class="sm mt center">Do not let this car in on this pass.</p>'}
      <button class="btn block mt" data-close>Scan another</button>`, { onClose: () => render({ quiet: true }) });
    el.querySelector('[data-in]')?.addEventListener('click', e => busy(e.currentTarget, async () => {
      await api(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { sig } }); closeSheet(); toast(`Checked in: bay ${b.stall}. The bill starts now.`);
    }));
    el.querySelector('[data-plate]')?.addEventListener('click', () => plateSheet(b, () => {}));
  } catch (e) { toast(e.status === 404 ? `No booking ${id} at your parking.` : e.message, 'error'); }
}

async function scan() {
  return {
    title: 'Scan QR pass',
    html: `<div class="card"><video class="scan-video" data-video playsinline muted aria-label="Camera"></video>
      <p class="sm muted center mt" data-msg>Point the camera at the driver's QR pass or monthly pass.</p>
      <button class="btn primary block mt" data-start>${ico('camera')} Start camera</button></div>
      <button class="btn block mt" data-walkin>${ico('car')} Walk-in car (no booking)</button>
      <form class="card mt stack" data-manual><label class="field"><span>Or type the booking ID</span><input class="input mono" name="id" placeholder="PK-2026-1088" autocapitalize="characters"></label>
        <button class="btn block">Check booking</button></form>`,
    after(page) {
      const video = page.querySelector('[data-video]'), msg = page.querySelector('[data-msg]');
      page.querySelector('[data-walkin]').onclick = () => { stopCamera(); walkinSheet(); };
      page.querySelector('[data-manual]').onsubmit = e => { e.preventDefault(); const v = e.target.id.value.trim(); if (v) showScanned(v); };
      page.querySelector('[data-start]').onclick = async e => {
        if (!('BarcodeDetector' in window)) { msg.textContent = "This phone can't read QR codes in the app. Type the booking ID below."; return; }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
          video.srcObject = stream; await video.play(); e.target.hidden = true;
          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          msg.textContent = 'Looking for a QR code…';
          const tick = async () => {
            if (!stream || !video.isConnected) return stopCamera();
            if (!document.querySelector('.sheet-bg')) {
              const codes = await detector.detect(video).catch(() => []);
              if (codes[0]) { navigator.vibrate?.(80); await showScanned(codes[0].rawValue); }
            }
            setTimeout(tick, 350);
          };
          tick();
        } catch { msg.textContent = 'Camera not allowed. Allow the camera for ParkEase in phone Settings, or type the booking ID.'; }
      };
    },
  };
}

// ------------------------------------------------------------ Admin
async function approvals() {
  const { lots: all } = await api('/api/lots?scope=mine');
  const pending = all.filter(l => l.approval === 'pending'), rest = all.filter(l => l.approval !== 'pending');
  const card = l => `<div class="card"><div class="between"><h3 class="ellipsis grow">${esc(l.name)}</h3>${badge(l.approval)}</div>
    <p class="sm muted" style="margin-top:4px">${esc(l.address)} · ${l.total} bays · ${rs(l.price)}/hour</p>
    <div class="row mt">${l.approval !== 'approved' ? `<button class="btn green grow" data-set="approved" data-id="${l.id}">Approve</button>` : ''}
      ${l.approval !== 'rejected' ? `<button class="btn danger grow" data-set="rejected" data-id="${l.id}">${l.approval === 'approved' ? 'Remove' : 'Reject'}</button>` : ''}
      <button class="icon-btn" data-go="mylot/${l.id}" aria-label="Open">${ico('chevronRight')}</button></div></div>`;
  return {
    title: 'Approvals',
    html: `<h2>Waiting (${pending.length})</h2><div class="list mt">${pending.map(card).join('') || '<div class="empty">Nothing waiting.</div>'}</div>
      <h2 class="mt">All parking (${rest.length})</h2><div class="list mt">${rest.map(card).join('')}</div>`,
    after(page) {
      page.querySelectorAll('[data-set]').forEach(b => b.onclick = async () => {
        if (b.dataset.set === 'rejected' && !await confirmSheet({ title: 'Hide this parking from drivers?', ok: 'Yes', danger: true })) return;
        busy(b, async () => { await api(`/api/admin/lots/${b.dataset.id}/approval`, { method: 'POST', body: { status: b.dataset.set } }); toast('Saved. The owner was told.'); render({ quiet: true }); });
      });
    },
  };
}

let userQ = '';
async function users() {
  const { users: all } = await api('/api/admin/users');
  const role = { driver: 'Driver', owner: 'Owner', admin: 'Admin' };
  return {
    title: 'Users',
    html: `<input class="input" type="search" placeholder="Search name or email" data-q value="${esc(userQ)}" aria-label="Search users"><div class="list mt" data-list></div>`,
    after(page) {
      const draw = () => {
        const q = userQ.toLowerCase();
        page.querySelector('[data-list]').innerHTML = all.filter(u => !q || (u.name + u.email).toLowerCase().includes(q)).map(u => `<button class="card" data-u="${u.id}">
          <div class="between"><b class="ellipsis grow">${esc(u.name)}</b><span class="badge gray">${role[u.role]}</span>${u.status !== 'active' ? badge(u.status) : ''}</div>
          <p class="sm muted ellipsis" style="margin-top:4px">${esc(u.email)} · joined ${ago(u.created)}</p></button>`).join('');
        page.querySelectorAll('[data-u]').forEach(b => b.onclick = () => userSheet(all.find(u => u.id === b.dataset.u)));
      };
      draw();
      page.querySelector('[data-q]').oninput = e => { userQ = e.target.value; draw(); };
    },
  };
}

function userSheet(u) {
  const me = u.id === state.me.id;
  const el = sheet(`<h2>${esc(u.name)}</h2><div class="mt">${kv([['Email', esc(u.email)], ['Phone', esc(u.phone) || '—'], ['Car', esc(u.vehicle) || '—'], ['Status', badge(u.status)]])}</div>
    ${me ? '<p class="sm muted mt">This is you.</p>' : `
    <label class="field mt"><span>Role</span><select class="input" data-role>${['driver', 'owner', 'admin'].map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></label>
    <button class="btn block mt ${u.status === 'active' ? 'danger' : 'green'}" data-status>${u.status === 'active' ? 'Suspend account' : 'Reactivate account'}</button>`}`);
  const save = (btn, body, msg) => busy(btn, async () => { await api('/api/admin/users/' + u.id, { method: 'PATCH', body }); closeSheet(); toast(msg); render({ quiet: true }); });
  el.querySelector('[data-role]')?.addEventListener('change', e => save(null, { role: e.target.value }, 'Role changed.'));
  el.querySelector('[data-status]')?.addEventListener('click', e => save(e.currentTarget, { status: u.status === 'active' ? 'suspended' : 'active' }, u.status === 'active' ? 'Suspended and logged out.' : 'Reactivated.'));
}

// Admin: every issue, with replies. Driver: their own reports.
async function issues() {
  const { issues: all } = await api('/api/issues');
  const admin = isAdmin();
  return {
    title: admin ? 'Issues' : 'My reported problems', back: !admin,
    html: `${admin ? '' : `<button class="btn primary block" data-new>${ico('flag')} Report a problem</button><div class="mt"></div>`}
      <div class="list">${all.length ? all.map(i => `<button class="card" data-i="${i.id}" ${admin ? '' : 'disabled style="cursor:default;opacity:1"'}>
        <div class="between"><b class="ellipsis grow">${esc(i.category)}</b>${badge(i.status)}</div>
        <p class="sm" style="margin-top:6px">${esc(i.message)}</p>
        ${i.adminNote ? `<p class="sm mt" style="margin-top:8px;color:var(--blue-dark)"><b>Admin:</b> ${esc(i.adminNote)}</p>` : ''}
        <p class="xs muted" style="margin-top:6px">${admin ? esc(i.userName) + ' · ' : ''}${ago(i.created)}${i.bookingId ? ' · ' + esc(i.bookingId) : ''}</p></button>`).join('') : '<div class="empty">No problems reported.</div>'}</div>`,
    after(page) {
      page.querySelector('[data-new]')?.addEventListener('click', () => reportSheet());
      if (admin) page.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
        const i = all.find(x => x.id === b.dataset.i);
        const el = sheet(`<h2>${esc(i.category)}</h2><p class="mt">${esc(i.message)}</p><p class="xs muted mt">${esc(i.userName)} · ${ago(i.created)}</p>
          <label class="field mt"><span>Status</span><select class="input" name="status">${['open', 'in-progress', 'resolved'].map(s => `<option value="${s}" ${i.status === s ? 'selected' : ''}>${s.replace('-', ' ')}</option>`).join('')}</select></label>
          <label class="field mt"><span>Reply to the driver</span><textarea class="input" name="adminNote" maxlength="500">${esc(i.adminNote)}</textarea></label>
          <button class="btn primary block mt">Save and notify</button>`);
        el.querySelector('.primary').onclick = e => busy(e.currentTarget, async () => {
          await api('/api/issues/' + i.id, { method: 'PATCH', body: { status: el.querySelector('[name=status]').value, adminNote: el.querySelector('[name=adminNote]').value } });
          closeSheet(); toast('Saved. The driver was told.'); render({ quiet: true });
        });
      });
    },
  };
}

export const staffRoutes = {
  dash: Object.assign(dash, { roles: OA }),
  lots: Object.assign(lots, { roles: O }),
  mylot: Object.assign(mylot, { roles: OA }),
  'lot-bookings': Object.assign(lotBookings, { roles: OS }),
  scan: Object.assign(scan, { roles: OS }),
  approvals: Object.assign(approvals, { roles: A }),
  users: Object.assign(users, { roles: A }),
  issues: Object.assign(issues, { roles: ['admin', 'driver'] }),
};
