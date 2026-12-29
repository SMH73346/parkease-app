import { api, store } from './api.js';
import { state, go, render, refreshMe, refreshReminders } from './app.js';
import { esc, ico, rs, hm, when, mins, dateInput, timeInput, fromInputs, toast, sheet, closeSheet, busy, confirmSheet, kv, badge, freeClass, $ } from './ui.js';

const D = ['driver'];
const HOUR = 3600000;

// ------------------------------------------------------------ Find
let filter = 'all', query = '', city = store.get('pe_city') || '';
let here = null; // {lat, lng} once the driver taps Near me
const km = l => here ? Math.hypot((l.lat - here.lat) * 111, (l.lng - here.lng) * 111 * Math.cos(here.lat * Math.PI / 180)) : null;
function locate() {
  return new Promise((ok, fail) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(
    p => ok(here = { lat: p.coords.latitude, lng: p.coords.longitude }),
    () => fail(new Error("Couldn't get your location. Allow location for ParkEase in phone Settings.")), { timeout: 10000, maximumAge: 120000 })
    : fail(new Error('Location is not available on this phone.')));
}

function lotCard(l) {
  const fav = state.favorites.includes(l.id);
  return `<button class="card lot ${l.live ? 'live' : ''}" data-go="lot/${l.id}">
    <div class="lot-free ${freeClass(l.available, l.total)}"><b>${l.available}</b><span class="xs">free</span></div>
    <div class="grow">
      <div class="between"><h3 class="ellipsis">${esc(l.name)}</h3>${fav ? `<span style="color:var(--red)" aria-label="Favourite">${ico('heartFill', 18)}</span>` : ''}</div>
      <p class="sm muted ellipsis">${esc([l.area, l.city].filter(Boolean).join(', ') || l.address)}</p>
      <div class="row wrap mt" style="gap:6px;margin-top:8px">
        <span class="badge gray">${rs(l.priceNow)}/hour</span>
        ${km(l) != null ? `<span class="badge gray">${km(l) < 10 ? km(l).toFixed(1) : Math.round(km(l))} km</span>` : ''}
        ${l.rating ? `<span class="badge gray">${ico('starFill', 13)} ${l.rating}</span>` : ''}
        ${l.live ? `<span class="badge">${ico('zap', 13)} Live sensors</span>` : ''}
        ${l.ev ? '<span class="badge green">EV</span>' : ''}${l.accessible ? '<span class="badge gray">Accessible</span>' : ''}
      </div>
    </div></button>`;
}

async function parkedBar() {
  const { bookings } = await api('/api/bookings');
  const now = Date.now();
  const active = bookings.find(b => b.status === 'active');
  const next = bookings.filter(b => b.status === 'confirmed' && b.start < now + 3 * HOUR).sort((a, b) => a.start - b.start)[0];
  if (active) return `<div class="parked">
      <div class="between"><div><p class="xs muted">Parked now</p><h3>${esc(active.lotName)} · Bay ${esc(active.stall)}</h3></div><span class="badge green">${mins(active.bill.mins)}</span></div>
      <p class="sm mt" style="margin-top:6px">Bill so far <b>${rs(active.bill.total)}</b> · ${active.bill.left > 0 ? `${mins(active.bill.left)} left` : '<b>past your booked time</b>'}</p>
      <div class="row mt"><button class="btn grow" data-go="booking/${active.id}">Details</button><button class="btn green grow" data-checkout="${active.id}">Check out</button></div></div>`;
  if (next) return `<button class="parked card" data-go="booking/${next.id}" style="border:0">
      <p class="xs muted">Next booking</p><h3>${esc(next.lotName)} · Bay ${esc(next.stall)}</h3>
      <p class="sm" style="margin-top:4px">${when(next.start)} · tap to show your QR pass</p></button>`;
  return '';
}

async function find() {
  const [{ lots }, bar] = await Promise.all([api('/api/lots'), parkedBar()]);
  const tour = !store.get('pe_tour_done');
  const cities = [...new Set(lots.map(l => l.city).filter(Boolean))].sort();
  if (city && !cities.includes(city)) city = '';
  return {
    title: 'Find parking',
    html: `${bar ? bar + '<div class="mt"></div>' : ''}
      ${tour ? `<div class="card" style="background:var(--blue-soft);border-color:#BFD3FF">
        <div class="between"><h3>How it works</h3><button class="icon-btn plain" aria-label="Close tips" data-tour>${ico('x')}</button></div>
        <ol class="sm" style="margin:8px 0 0;padding-left:20px"><li>Pick a parking with free bays.</li><li>Choose your time and a green bay.</li><li>Show your QR pass at the gate.</li><li>Check out when you leave.</li></ol></div><div class="mt"></div>` : ''}
      <button class="btn primary block" data-parknear>${ico('zap')} Park now near me</button>
      <div class="row mt">
        <label class="grow"><span style="position:absolute;left:-9999px">Search</span>
          <input class="input" type="search" data-q placeholder="Search by name or area" value="${esc(query)}"></label>
        <label><span style="position:absolute;left:-9999px">City</span>
          <select class="input" data-city style="width:auto;max-width:150px">${['', ...cities].map(c => `<option value="${esc(c)}" ${c === city ? 'selected' : ''}>${c || 'All cities'}</option>`).join('')}</select></label>
      </div>
      <div class="chips mt" role="group" aria-label="Filter">${[['all', 'All'], ['near', 'Near me'], ['fav', 'Favourites'], ['live', 'Live'], ['ev', 'EV charging'], ['acc', 'Accessible']]
        .map(([k, t]) => `<button class="chip" data-f="${k}" aria-pressed="${filter === k}">${t}</button>`).join('')}</div>
      <div class="list mt" data-list></div>`,
    after(page) {
      const list = page.querySelector('[data-list]');
      const draw = () => {
        const q = query.toLowerCase();
        const shown = lots.filter(l => (!city || l.city === city || l.live) && (!q || (l.name + ' ' + l.area + ' ' + l.address + ' ' + (l.city || '')).toLowerCase().includes(q))
          && (filter === 'all' || filter === 'near' || (filter === 'fav' && state.favorites.includes(l.id)) || (filter === 'live' && l.live) || (filter === 'ev' && l.ev) || (filter === 'acc' && l.accessible)))
          .sort((a, b) => filter === 'near' && here ? km(a) - km(b) : b.live - a.live || (b.available > 0) - (a.available > 0) || b.available - a.available);
        list.innerHTML = shown.length ? shown.map(lotCard).join('') : `<div class="empty">${filter === 'fav' ? 'No favourites yet. Open a parking and tap the heart.' : 'No parking matches.'}</div>`;
      };
      draw();
      page.querySelector('[data-q]').oninput = e => { query = e.target.value; draw(); };
      page.querySelector('[data-city]').onchange = e => { city = e.target.value; store.set('pe_city', city || null); draw(); };
      page.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => {
        if (b.dataset.f === 'near' && !here) { try { await locate(); } catch (e) { return toast(e.message, 'error'); } }
        filter = b.dataset.f; page.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', x === b)); draw();
      });
      // Park now near me: closest parking with a free bay (or the emptiest one in the chosen city without location), straight to paying.
      page.querySelector('[data-parknear]').onclick = e => busy(e.currentTarget, async () => {
        await locate().catch(() => null);
        const open = lots.filter(l => l.available > 0 && (!city || l.city === city || here));
        const pickLot = open.sort((a, b) => here ? km(a) - km(b) : b.available - a.available)[0];
        if (!pickLot) throw new Error('No free bays nearby right now.');
        draft[pickLot.id] = { start: soon(), hours: 2, stall: null, payNow: true };
        go('lot/' + pickLot.id);
      });
      page.querySelector('[data-tour]')?.addEventListener('click', e => { store.set('pe_tour_done', true); e.target.closest('.card').remove(); });
      bindCheckout(page);
    },
  };
}

// ------------------------------------------------------------ Lot detail + booking (When → Bay → Pay → Done)
const draft = {};

async function lot([id]) {
  const now = Date.now();
  const d = draft[id] ||= { start: soon(), hours: 2, stall: null };
  if (d.start < now - 5 * 60000) d.start = soon();
  const { lot: l } = await api(`/api/lots/${encodeURIComponent(id)}?start=${d.start}&hours=${d.hours}`);
  if (d.stall && l.stalls.find(s => s.num === d.stall)?.state !== 'available') d.stall = null;
  const fav = state.favorites.includes(l.id);
  const total = l.priceNow * d.hours;
  const best = bestBay(l), chosen = d.stall ? l.stalls.find(s => s.num === d.stall) : best;
  const tomorrow9 = new Date(now + 864e5); tomorrow9.setHours(9, 0, 0, 0);
  const evening = new Date(now); evening.setHours(18, 0, 0, 0);
  const startChips = [[soon(), 'Now'], [soon() + 1800000, 'In 30 min'], [soon() + 3600000, 'In 1 hour'],
    ...(evening.getTime() > now + 3600000 ? [[evening.getTime(), 'This evening 6:00']] : []), [tomorrow9.getTime(), 'Tomorrow 9:00']];
  const label = { available: 'Free', reserved: 'Booked', occupied: 'Taken' };
  return {
    title: l.name, back: true,
    actions: `<button class="icon-btn plain" data-fav aria-pressed="${fav}" aria-label="${fav ? 'Remove from favourites' : 'Add to favourites'}" style="color:${fav ? 'var(--red)' : 'inherit'}">${ico(fav ? 'heartFill' : 'heart', 22)}</button>`,
    html: `
      ${l.live ? `<div class="banner blue">${ico('zap', 16)} Live sensors: park in your booked bay and you're checked in automatically. Leave and you're checked out. The barrier opens when your pass is scanned.</div><div class="mt"></div>` : ''}
      <div class="card">
        <p class="sm muted">${esc(l.address)}</p>
        <div class="row wrap" style="gap:6px;margin-top:10px">
          <span class="badge">${rs(l.priceNow)}/hour</span>
          ${l.priceParts.length ? `<span class="badge amber">${esc(l.priceParts.join(', '))}</span>` : ''}
          ${l.rating ? `<span class="badge gray">${ico('starFill', 13)} ${l.rating} (${l.reviews})</span>` : ''}
          <span class="badge gray">${esc(l.hoursLabel || (l.open24 ? 'Open 24 hours' : `${l.openTime}–${l.closeTime}`))}</span>
        </div>
        ${l.gateNote ? `<p class="sm mt">${esc(l.gateNote)}</p>` : ''}
        <div class="row mt">
          <a class="btn grow" href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}" target="_blank" rel="noopener">${ico('navigation')} Directions</a>
          ${l.contact ? `<a class="btn grow" href="tel:${esc(l.contact.replace(/\s/g, ''))}">${ico('phone')} Call</a>` : ''}
        </div>
      </div>

      ${l.approval === 'approved' && l.active ? `<button class="btn primary block mt" data-parknow ${best ? '' : 'disabled'}>${ico('zap')} ${best ? `Park now · next 2 hours · bay ${esc(best.num)}` : 'Full right now'}</button>` : ''}

      <h2 class="mt">1. When</h2>
      <div class="card mt stack">
        <div><p class="sm b">Arrive</p><div class="chips mt" style="margin-top:6px" role="group" aria-label="Arrive">${startChips.map(([t, label]) =>
          `<button class="chip" data-start="${t}" aria-pressed="${Math.abs(t - d.start) < 60000}">${label}</button>`).join('')}
          <button class="chip" data-other aria-pressed="${!startChips.some(([t]) => Math.abs(t - d.start) < 60000)}">${startChips.some(([t]) => Math.abs(t - d.start) < 60000) ? 'Other time' : when(d.start)}</button></div></div>
        <div class="row wrap" data-pickers ${startChips.some(([t]) => Math.abs(t - d.start) < 60000) ? 'hidden' : ''} style="gap:10px">
          <label class="field grow" style="min-width:140px"><span>Date</span><input class="input" type="date" data-date value="${dateInput(d.start)}" min="${dateInput(now)}"></label>
          <label class="field grow" style="min-width:110px"><span>Time</span><input class="input" type="time" data-time value="${timeInput(d.start)}"></label>
        </div>
        <div><p class="sm b">Stay for</p><div class="chips mt" style="margin-top:6px" role="group" aria-label="Stay for">${[1, 2, 3, 4, 6, 8].map(h =>
          `<button class="chip" data-hours="${h}" aria-pressed="${d.hours === h}">${h} h</button>`).join('')}</div>
          <p class="sm muted" style="margin-top:6px">Until ${hm(d.start + d.hours * HOUR)}</p></div>
      </div>

      <div class="between mt"><h2>2. Bay</h2><span class="sm muted">${l.available} of ${l.total} free</span></div>
      <div class="card mt">${chosen ? `<div class="between"><div><b>Bay ${esc(chosen.num)}</b><p class="sm muted">${d.stall ? 'Your choice' : 'Best free bay, picked for you'}${chosen.ev ? ' · EV charging' : ''}${chosen.accessible ? ' · accessible' : ''}</p></div>
          <button class="btn" data-change aria-expanded="${!!d.showBays}">${d.showBays ? 'Hide bays' : 'Change bay'}</button></div>` : '<p class="b">No free bay at this time. Try another time.</p>'}</div>
      <div data-baybox ${d.showBays || !chosen ? '' : 'hidden'}>
      <div class="legend mt"><span><i style="background:var(--green-soft);border:1.5px solid #9BD9B2"></i>Free</span><span><i style="background:var(--yellow-soft);border:1.5px solid #EFD58A"></i>Booked</span>
        <span><i style="background:var(--red-soft);border:1.5px solid #F2B5B5"></i>Taken</span><span><i style="background:var(--blue-soft);border:1.5px solid var(--blue)"></i>Yours</span></div>
      <div class="bays mt" role="group" aria-label="Bays">${l.stalls.map(s => {
        const st = s.mine ? 'mine' : s.state;
        return `<button class="bay ${st}" data-bay="${esc(s.num)}" aria-pressed="${chosen?.num === s.num}" ${s.state !== 'available' ? 'aria-disabled="true"' : ''}
          aria-label="Bay ${esc(s.num)}, ${s.mine ? 'your booking' : label[s.state]}${s.ev ? ', EV charging' : ''}${s.accessible ? ', accessible' : ''}">
          ${esc(s.num)}<small>${s.mine ? 'Yours' : label[s.state]}${s.ev ? ' ⚡' : ''}${s.accessible ? ' ♿' : ''}</small></button>`;
      }).join('')}</div></div>

      <div class="card mt between" style="background:var(--blue-soft);border-color:#BFD3FF">
        <div><b>Park here every day?</b><p class="sm">Monthly pass: ${rs(l.monthly)} for 30 days, any time.</p></div>
        <button class="btn" data-pass>Get pass</button></div>

      ${l.reviewList.length ? `<h2 class="mt">Reviews</h2><div class="list mt">${l.reviewList.slice(0, 5).map(r => `<div class="card">
        <div class="between"><b>${esc(r.userName)}</b><span class="stars" aria-label="${r.rating} out of 5">${ico('starFill', 14).repeat(r.rating)}</span></div>
        ${r.text ? `<p class="sm mt" style="margin-top:6px">${esc(r.text)}</p>` : ''}</div>`).join('')}</div>` : ''}
      <div style="height:84px"></div>
      <div class="map-card card" style="bottom:calc(74px + var(--bottom))" ${chosen ? '' : 'hidden'} data-bar>
        <div class="between"><div><b>Bay ${esc(chosen?.num || '')}</b><p class="sm muted">${when(d.start)} · ${d.hours} h · about ${rs(total)}</p></div>
          <button class="btn primary" data-continue>Continue</button></div></div>`,
    after(page) {
      const redraw = () => render({ quiet: true });
      const pick = () => paySheet(l, { ...d, stall: chosen.num });
      if (d.payNow) { d.payNow = false; if (chosen) pick(); }
      page.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { d.start = +b.dataset.start; d.stall = null; redraw(); });
      page.querySelector('[data-other]').onclick = () => { page.querySelector('[data-pickers]').hidden = false; page.querySelector('[data-date]').focus(); };
      page.querySelector('[data-date]').onchange = page.querySelector('[data-time]').onchange = () => {
        const t = fromInputs(page.querySelector('[data-date]').value, page.querySelector('[data-time]').value);
        if (!t) return;
        if (t < Date.now() - 5 * 60000) { toast('That time has passed. Pick a later time.', 'error'); return redraw(); }
        d.start = t; d.stall = null; redraw();
      };
      page.querySelectorAll('[data-hours]').forEach(b => b.onclick = () => { d.hours = +b.dataset.hours; redraw(); });
      page.querySelector('[data-change]')?.addEventListener('click', () => { d.showBays = !d.showBays; redraw(); });
      page.querySelectorAll('[data-bay]').forEach(b => b.onclick = () => {
        const s = l.stalls.find(x => x.num === b.dataset.bay);
        if (s.mine) return toast('You already booked this bay for this time.');
        if (s.state !== 'available') return toast(`Bay ${s.num} is ${label[s.state].toLowerCase()} at this time. Pick a green one.`);
        d.stall = s.num; redraw();
      });
      page.querySelector('[data-continue]')?.addEventListener('click', pick);
      page.querySelector('[data-parknow]')?.addEventListener('click', () => {
        Object.assign(d, { start: soon(), hours: 2, stall: null, payNow: true }); redraw();
      });
      page.querySelector('[data-pass]').onclick = () => passBuySheet(l);
      document.querySelector('[data-fav]').onclick = e => busy(e.currentTarget, async () => {
        await api('/api/favorites/' + l.id, { method: fav ? 'DELETE' : 'PUT' }); await refreshMe(); toast(fav ? 'Removed from favourites.' : 'Added to favourites.'); redraw();
      });
    },
  };
}

const soon = () => Math.ceil((Date.now() + 2 * 60000) / 300000) * 300000;

// Best free bay: lowest number (nearest the entrance), keeping EV and accessible bays for those who need them.
function bestBay(l) {
  const free = l.stalls.filter(s => s.state === 'available' && !s.mine);
  return free.find(s => !s.ev && !s.accessible) || free[0] || null;
}

const METHODS = [['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['card', 'Card']];
const methodPicker = () => `<div class="field mt"><span>Pay with</span><div class="seg" role="radiogroup" data-methods>${METHODS.map(([k, t], i) =>
  `<button type="button" role="radio" data-m="${k}" aria-pressed="${i === 0}" aria-checked="${i === 0}">${t}</button>`).join('')}</div></div>`;
function bindMethods(el) {
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => el.querySelectorAll('[data-m]').forEach(x => {
    x.setAttribute('aria-pressed', x === b); x.setAttribute('aria-checked', x === b); }));
  return () => el.querySelector('[data-m][aria-pressed="true"]').dataset.m;
}
// Simulated wallet approval, so the demo feels like a real payment without any money moving.
const fakeApproval = m => new Promise(r => setTimeout(r, m === 'card' ? 600 : 1200));

function paySheet(l, d) {
  const total = l.priceNow * d.hours, advance = Math.min(100, total);
  const el = sheet(`<h2>3. Confirm and pay</h2>
    <div class="mt">${kv([['Parking', esc(l.name)], ['Bay', esc(d.stall)], ['Arrive', when(d.start)], ['Until', hm(d.start + d.hours * HOUR)],
      ['Rate', `${rs(l.priceNow)}/hour`], ['Estimated total', rs(total)], ['Pay now (advance)', rs(advance)]])}</div>
    <label class="field mt"><span>Car number plate</span><input class="input" name="vehicle" value="${esc(state.me.vehicle)}" autocapitalize="characters" placeholder="e.g. LEA-4821"></label>
    ${methodPicker()}
    <p class="xs muted mt">Demo payment, no real money. You pay for the time you actually park (per 15 minutes) when you leave; the advance comes off.
      Cancel free until 1 hour before; Rs 20 within the hour; Rs 50 if you don't arrive within 30 minutes.</p>
    <button class="btn primary block mt" data-pay>${ico('lock')} Pay ${rs(advance)} and book</button>
    <button class="btn block mt" data-close style="border:0">Back</button>`);
  const method = bindMethods(el);
  el.querySelector('[data-pay]').onclick = async e => {
    const m = method();
    const booking = await busy(e.currentTarget, async () => {
      if (m !== 'card') e.currentTarget.textContent = `Waiting for ${m === 'jazzcash' ? 'JazzCash' : 'Easypaisa'} approval…`;
      await fakeApproval(m);
      return (await api('/api/bookings', { method: 'POST',
        body: { lotId: l.id, stall: d.stall, start: d.start, hours: d.hours, vehicle: el.querySelector('[name=vehicle]').value, method: m } })).booking;
    });
    if (draft[l.id]) draft[l.id].stall = null;
    closeSheet();
    if (booking) { doneSheet(booking); refreshReminders(); }
    else render({ quiet: true }); // someone else may have just taken the bay: show the fresh bay list
  };
}

function passBuySheet(l) {
  const el = sheet(`<h2>Monthly pass</h2><p class="sm mt">${esc(l.name)}: park any time for 30 days. Show the pass at the gate, no booking needed.</p>
    <div class="mt">${kv([['Price', rs(l.monthly)], ['Valid', '30 days from today']])}</div>
    <label class="field mt"><span>Car number plate</span><input class="input" name="plate" value="${esc(state.me.vehicle)}" autocapitalize="characters" placeholder="e.g. LEA-4821"></label>
    ${methodPicker()}
    <p class="xs muted mt">Demo payment, no real money.</p>
    <button class="btn primary block mt" data-buy>Pay ${rs(l.monthly)}</button>`);
  const method = bindMethods(el);
  el.querySelector('[data-buy]').onclick = async e => {
    const m = method();
    const p = await busy(e.currentTarget, async () => { await fakeApproval(m);
      return (await api('/api/passes', { method: 'POST', body: { lotId: l.id, plate: el.querySelector('[name=plate]').value, method: m } })).pass; });
    if (p) { closeSheet(); passSheet(p); }
  };
}

function passSheet(p) {
  const el = sheet(`<div class="center"><h2>Monthly pass</h2><p class="sm muted mt">${esc(p.lotName)} · ${esc(p.plate)}</p></div>
    <div class="qr mt" data-qr></div>
    <div class="mt">${kv([['Status', p.valid ? `<span style="color:var(--green)">Valid · ${p.daysLeft} days left</span>` : '<span style="color:var(--red)">Expired</span>'],
      ['Valid until', when(p.end)], ['Used', `${p.uses} time${p.uses === 1 ? '' : 's'}`], ['Pass', `<span class="mono">${esc(p.id)}</span>`]])}</div>
    <p class="sm center mt">Show this at the gate. The guard scans it; no booking needed.</p>`);
  const box = el.querySelector('[data-qr]');
  if (window.QRCode && p.pass) new window.QRCode(box, { text: JSON.stringify({ t: 'parkease-pass', id: p.id, s: p.pass }), width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M });
  else box.innerHTML = `<p class="mono b">${esc(p.id)}</p>`;
}

function doneSheet(b) {
  const el = sheet(`<div class="center"><div style="color:var(--green)">${ico('checkCircle', 48)}</div><h2>Booked!</h2>
    <p class="sm muted mt">${esc(b.lotName)} · Bay ${esc(b.stall)} · ${when(b.start)}</p></div>
    <div class="qr mt" data-qr></div><p class="sm center mt">Show this QR pass at the gate. It is also in <b>Bookings</b>.</p>
    <p class="xs muted center mono mt">${esc(b.id)}</p>
    <button class="btn primary block mt" data-view>View booking</button>`, { onClose: () => render({ quiet: true }) });
  drawQR(el.querySelector('[data-qr]'), b);
  el.querySelector('[data-view]').onclick = () => { closeSheet(); go('booking/' + b.id); };
}

export function drawQR(el, b) {
  const id = b.id, text = JSON.stringify({ t: 'parkease', id, s: b.pass });
  if (window.QRCode) { el.innerHTML = ''; new window.QRCode(el, { text, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M }); }
  else el.innerHTML = `<p class="mono b">${esc(id)}</p>`;
}

// ------------------------------------------------------------ Map
const VENDOR = 'vendor/';
function loadAsset(tag, url) {
  return new Promise((ok, fail) => {
    const el = document.createElement(tag);
    if (tag === 'link') { el.rel = 'stylesheet'; el.href = url; } else { el.src = url; }
    el.onload = ok; el.onerror = () => fail(new Error('Could not load the map.'));
    document.head.append(el);
  });
}
let mapLoading;
function loadMap() {
  return mapLoading ||= Promise.all([loadAsset('link', VENDOR + 'leaflet/leaflet.css'), loadAsset('link', VENDOR + 'maplibre/maplibre-gl.css')])
    .then(() => window.L || loadAsset('script', VENDOR + 'leaflet/leaflet.js'))
    .then(() => window.maplibregl || loadAsset('script', VENDOR + 'maplibre/maplibre-gl.js'))
    .then(() => window.L.maplibreGL || loadAsset('script', VENDOR + 'maplibre/leaflet-maplibre-gl.js'))
    .then(() => Promise.all([loadAsset('link', VENDOR + 'markercluster/MarkerCluster.css'), window.L.markerClusterGroup || loadAsset('script', VENDOR + 'markercluster/leaflet.markercluster.js')]))
    .catch(e => { mapLoading = null; throw e; });
}

async function mapScreen() {
  const [{ lots }] = await Promise.all([api('/api/lots'), loadMap()]);
  return {
    title: 'Map',
    actions: `<button class="icon-btn plain" aria-label="Show my location" data-locate>${ico('locate', 22)}</button>`,
    html: '<div id="map" role="application" aria-label="Map of parking"></div><div class="map-card card" data-card hidden></div>',
    after(page) {
      const L = window.L;
      const map = L.map('map', { zoomControl: false, maxZoom: 19 }).setView([31.52, 74.35], 12);
      try { L.maplibreGL({ style: 'https://tiles.openfreemap.org/styles/liberty' }).addTo(map); } catch { toast('Street map needs a newer phone (WebGL). Pins still work.', 'error'); }
      map.attributionControl.addAttribution('<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>');
      const card = page.querySelector('[data-card]');
      // Nearby parkings group into one pin with their total free bays; tap it to zoom in.
      const group = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50,
        iconCreateFunction: c => { const free = c.getAllChildMarkers().reduce((n, m) => n + m.options.free, 0);
          return L.divIcon({ className: '', html: `<div class="pin cluster">${free}<small>${c.getChildCount()} lots</small></div>`, iconSize: [52, 40], iconAnchor: [26, 20] }); } });
      map.addLayer(group);
      lots.forEach(l => {
        const icon = L.divIcon({ className: '', html: `<div class="pin ${l.live ? 'live' : freeClass(l.available, l.total)}">${l.available}</div>`, iconSize: [34, 30], iconAnchor: [17, 15] });
        L.marker([l.lat, l.lng], { icon, title: `${l.name}: ${l.available} free`, keyboard: true, free: l.available }).addTo(group).on('click', () => {
          card.hidden = false;
          card.innerHTML = `<div class="between"><div class="grow"><h3 class="ellipsis">${esc(l.name)}</h3><p class="sm muted">${l.available} of ${l.total} free · ${rs(l.priceNow)}/hour</p></div>
            <button class="icon-btn plain" aria-label="Close" data-x>${ico('x')}</button></div><button class="btn primary block mt" data-go="lot/${l.id}">Open and book</button>`;
          card.querySelector('[data-x]').onclick = () => { card.hidden = true; };
        });
      });
      if (lots.length) map.fitBounds(lots.map(l => [l.lat, l.lng]), { padding: [40, 40], maxZoom: 14 });
      document.querySelector('[data-locate]').onclick = () => {
        if (!navigator.geolocation) return toast('Location is not available on this phone.', 'error');
        navigator.geolocation.getCurrentPosition(p => {
          L.circleMarker([p.coords.latitude, p.coords.longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#1463FF', fillOpacity: 1 }).addTo(map);
          map.setView([p.coords.latitude, p.coords.longitude], 14);
        }, () => toast("Couldn't get your location. Allow location for ParkEase in Settings.", 'error'), { timeout: 10000 });
      };
    },
  };
}

// ------------------------------------------------------------ Bookings
let bookTab = 'now';
const bookSeg = (up = 'Upcoming', past = 'Past') => `<div class="seg" role="group">${[['now', up], ['past', past], ['passes', 'Passes']].map(([k, t]) =>
  `<button data-t="${k}" aria-pressed="${bookTab === k}">${t}</button>`).join('')}</div>`;
const bindSeg = page => page.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { bookTab = b.dataset.t; render({ quiet: true }); });

async function passesTab() {
  const { passes } = await api('/api/passes');
  return {
    title: 'My bookings',
    html: `${bookSeg()}<div class="list mt">${passes.length ? passes.map(p => `<button class="card" data-pass="${p.id}">
        <div class="between"><h3 class="ellipsis grow">${esc(p.lotName)}</h3>${p.valid ? `<span class="badge green">${p.daysLeft} days left</span>` : '<span class="badge gray">Expired</span>'}</div>
        <p class="sm muted" style="margin-top:4px">Monthly pass · ${esc(p.plate)} · used ${p.uses} time${p.uses === 1 ? '' : 's'}</p></button>`).join('')
      : `<div class="empty">No monthly passes. Open a parking and tap <b>Get pass</b> to park there every day.</div>`}</div>`,
    after(page) {
      bindSeg(page);
      page.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => passSheet(passes.find(p => p.id === b.dataset.pass)));
    },
  };
}

async function bookings() {
  if (bookTab === 'passes') return passesTab();
  const { bookings: all } = await api('/api/bookings');
  const now = all.filter(b => b.status === 'active' || b.status === 'confirmed').sort((a, b) => a.start - b.start);
  const past = all.filter(b => b.status === 'completed' || b.status === 'cancelled');
  const shown = bookTab === 'now' ? now : past;
  return {
    title: 'My bookings',
    html: `${bookSeg(`Upcoming (${now.length})`, `Past (${past.length})`)}
      <div class="list mt">${shown.length ? shown.map(b => `<button class="card" data-go="booking/${b.id}">
        <div class="between"><h3 class="ellipsis grow">${esc(b.lotName)}</h3>${badge(b.status)}</div>
        <p class="sm muted" style="margin-top:4px">Bay ${esc(b.stall)} · ${when(b.start)}–${hm(b.end)}</p>
        <p class="sm" style="margin-top:4px">${b.status === 'active' ? `Bill so far <b>${rs(b.bill.total)}</b>` : b.status === 'confirmed' ? `Advance paid ${rs(b.paid)} · tap for QR pass` : `Paid ${rs(b.paid)}${b.refunded ? ` · refunded ${rs(b.refunded)}` : ''}`}</p>
      </button>`).join('') : `<div class="empty">${bookTab === 'now' ? `No upcoming bookings.<br><button class="btn primary mt" data-go="find">Find parking</button>` : 'No past bookings yet.'}</div>`}</div>`,
    after(page) {
      bindSeg(page);
    },
  };
}

function bindCheckout(page) {
  page.querySelectorAll('[data-checkout]').forEach(btn => btn.onclick = async () => {
    const { booking: b } = await api('/api/bookings/' + btn.dataset.checkout);
    const q = b.bill;
    if (!await confirmSheet({ title: 'Check out and pay?', ok: q.due ? `Pay ${rs(q.due)} and leave` : 'Check out',
      body: kv([['Time parked', mins(q.mins)], ['Bill', rs(q.total)], ['Advance paid', rs(q.paid)], ['Pay now', rs(q.due)], ['Refund to you', rs(q.refund)]]) + '<p class="xs muted mt">Demo payment, no real money.</p>' })) return;
    busy(btn, async () => {
      const r = await api(`/api/bookings/${b.id}/checkout`, { method: 'POST' });
      toast(`Checked out. Paid ${rs(r.receipt.due)}${r.receipt.refund ? `, refunded ${rs(r.receipt.refund)}` : ''}.`);
      render({ quiet: true });
    });
  });
}

async function booking([id]) {
  const { booking: b } = await api('/api/bookings/' + encodeURIComponent(id));
  const live = b.status === 'confirmed' || b.status === 'active';
  const staff = state.me.role !== 'driver';
  return {
    title: 'Booking', back: true,
    html: `
      <div class="card"><div class="between"><h2 class="grow">${esc(b.lotName)}</h2>${badge(b.status)}</div>
        <p class="sm muted mono" style="margin-top:4px">${esc(b.id)}</p></div>
      ${staff && b.userName ? `<p class="sm mt">Driver: <b>${esc(b.userName)}</b></p>` : ''}
      ${live && !staff ? `<div class="qr mt" data-qr></div><p class="sm center mt">${b.status === 'active' ? 'Checked in. Show this if the guard asks.' : 'Show this QR pass at the gate.'}</p>` : ''}
      ${b.status === 'active' ? `<div class="card mt"><h3>Live bill</h3><div class="mt">${kv([['Time parked', mins(b.bill.mins)], ['Bill so far', rs(b.bill.total)], ['Advance paid', rs(b.paid)],
        ['To pay at exit', rs(b.bill.due)], ['Time left', b.bill.left > 0 ? mins(b.bill.left) : '<span style="color:var(--red)">Past booked time</span>']])}</div>
        <p class="xs muted mt">${rs(b.rate * 15 / 60)} for every 15 minutes. Updates every minute.</p></div>` : ''}
      <div class="card mt">${kv([['Bay', esc(b.stall)], ['Arrive', when(b.start)], ['Until', hm(b.end)], ['Rate', `${rs(b.rate)}/hour`], ['Car', esc(b.vehicle) || '—'],
        ['Paid', rs(b.paid)], b.refunded ? ['Refunded', rs(b.refunded)] : null, b.cancelFee ? ['Fee', rs(b.cancelFee)] : null])}</div>
      <div class="stack mt">
        ${staff && b.status === 'confirmed' ? `<button class="btn green block" data-checkin>${ico('checkCircle')} Check in (car arrived)</button>` : ''}
        ${b.status === 'active' ? `<button class="btn green block" data-checkout="${b.id}">${ico('logout')} Check out</button>` : ''}
        ${live && !staff ? `<button class="btn block" data-extend>${ico('clock')} Extend time</button>` : ''}
        ${live && !staff ? `<a class="btn block" href="https://www.google.com/maps/dir/?api=1&destination=${b.lotLat},${b.lotLng}" target="_blank" rel="noopener">${ico('navigation')} Directions</a>` : ''}
        ${b.status === 'completed' ? `<button class="btn block" data-receipt>${ico('ticket')} Receipt</button>` : ''}
        ${b.status === 'completed' && !staff ? `<button class="btn block" data-review>${ico('star')} Rate this parking</button>` : ''}
        ${b.status === 'confirmed' ? `<button class="btn danger block" data-cancel>Cancel booking</button>` : ''}
        ${staff ? '' : `<button class="btn block" data-report style="border:0">${ico('flag')} Report a problem</button>`}
      </div>
      <h3 class="mt">History</h3>
      <div class="card mt">${b.history.slice().reverse().map(h => `<div class="kv"><span class="sm">${esc(h.text)}</span><span class="xs muted" style="white-space:nowrap">${when(h.at)}</span></div>`).join('')}</div>`,
    after(page) {
      const qr = page.querySelector('[data-qr]');
      if (qr) drawQR(qr, b);
      bindCheckout(page);
      if (b.status === 'active') setTimeout(() => location.hash.endsWith(b.id) && !document.querySelector('.sheet-bg') && render({ quiet: true }), 60000);
      page.querySelector('[data-cancel]')?.addEventListener('click', async e => {
        const q = b.cancel;
        if (staff) {
          const el = sheet(`<h2>Cancel ${esc(b.userName || 'this')}'s booking?</h2><p class="sm mt">The driver gets the full ${rs(b.paid)} back and no fee.</p>
            <label class="field mt"><span>Reason for the driver</span><input class="input" name="reason" maxlength="200" placeholder="e.g. Bay closed for repairs"></label>
            <div class="row mt"><button class="btn grow" data-close>Back</button><button class="btn danger grow" data-ok>Cancel booking</button></div>`);
          el.querySelector('[data-ok]').onclick = ev => busy(ev.currentTarget, async () => {
            await api(`/api/bookings/${b.id}/cancel`, { method: 'POST', body: { reason: el.querySelector('input').value } }); closeSheet(); toast('Cancelled. The driver was refunded and told.'); render({ quiet: true }); });
          return;
        }
        if (!await confirmSheet({ title: 'Cancel this booking?', ok: 'Cancel booking', danger: true, body: `<p>${esc(q.rule)}</p><div class="mt">${kv([['Fee', rs(q.fee)], ['Refund', rs(q.refund)]])}</div>` })) return;
        busy(e.target, async () => { await api(`/api/bookings/${b.id}/cancel`, { method: 'POST' }); toast('Booking cancelled. Bay released.'); render({ quiet: true }); });
      });
      page.querySelector('[data-extend]')?.addEventListener('click', () => {
        let hrs = 1;
        const el = sheet(`<h2>Extend time</h2><p class="sm muted mt">Now until ${hm(b.end)}.</p>
          <div class="row mt"><button class="icon-btn" data-m aria-label="Less">${ico('minus')}</button><b class="grow center" data-v aria-live="polite"></b><button class="icon-btn" data-p aria-label="More">${ico('plus')}</button></div>
          <button class="btn primary block mt" data-ok>Extend</button>`);
        const show = () => { el.querySelector('[data-v]').textContent = `+${hrs} h · until ${hm(b.end + hrs * HOUR)} · +${rs(b.rate * hrs)}`; };
        show();
        el.querySelector('[data-m]').onclick = () => { hrs = Math.max(1, hrs - 1); show(); };
        el.querySelector('[data-p]').onclick = () => { hrs = Math.min(12, hrs + 1); show(); };
        el.querySelector('[data-ok]').onclick = e => busy(e.currentTarget, async () => { await api(`/api/bookings/${b.id}/extend`, { method: 'POST', body: { hours: hrs } }); closeSheet(); toast('Time extended.'); render({ quiet: true }); });
      });
      page.querySelector('[data-review]')?.addEventListener('click', () => {
        let rating = 5;
        const el = sheet(`<h2>Rate ${esc(b.lotName)}</h2><div class="stars mt" role="radiogroup" aria-label="Rating" data-stars></div>
          <label class="field mt"><span>Comment (optional)</span><textarea class="input" name="text" maxlength="500"></textarea></label>
          <button class="btn primary block mt" data-ok>Send review</button>`);
        const draw = () => { el.querySelector('[data-stars]').innerHTML = [1, 2, 3, 4, 5].map(n => `<button role="radio" aria-checked="${n === rating}" aria-label="${n} star${n > 1 ? 's' : ''}" data-s="${n}">${ico(n <= rating ? 'starFill' : 'star', 30)}</button>`).join('');
          el.querySelectorAll('[data-s]').forEach(s => s.onclick = () => { rating = +s.dataset.s; draw(); }); };
        draw();
        el.querySelector('[data-ok]').onclick = e => busy(e.currentTarget, async () => { await api(`/api/lots/${b.lotId}/reviews`, { method: 'POST', body: { rating, text: el.querySelector('textarea').value } }); closeSheet(); toast('Thanks for your review!'); });
      });
      page.querySelector('[data-receipt]')?.addEventListener('click', () => receiptSheet(b));
      page.querySelector('[data-report]')?.addEventListener('click', () => reportSheet({ lotId: b.lotId, bookingId: b.id }));
      page.querySelector('[data-checkin]')?.addEventListener('click', () => plateSheet(b));
    },
  };
}

// Staff check-in without the QR: the plate on the car must match the booking.
const METHOD_NAMES = { jazzcash: 'JazzCash', easypaisa: 'Easypaisa', card: 'Card', online: 'Online', cash: 'Cash', 'walk-in': 'Cash at exit' };
function receiptSheet(b) {
  const rows = [['Receipt', b.id], ['Parking', b.lotName], ['Bay', b.stall], ['Car', b.vehicle || '—'], ['Arrived', when(b.checkedIn || b.start)],
    ['Left', b.checkedOut ? when(b.checkedOut) : '—'], ['Rate', `${rs(b.rate)}/hour`], ['Total', rs(b.total)], ['Paid with', METHOD_NAMES[b.method] || b.method],
    ...(b.refunded ? [['Refunded', rs(b.refunded)]] : [])];
  const text = `SMH ParkEase receipt (demo, no real money)\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}`;
  const el = sheet(`<h2>Receipt</h2><div class="mt">${kv(rows.map(([k, v]) => [k, esc(v)]))}</div>
    <p class="xs muted mt">Demo receipt. No real money was paid.</p>
    <button class="btn primary block mt" data-share>${ico('send')} Share receipt</button>`);
  el.querySelector('[data-share]').onclick = () => shareText('Parking receipt ' + b.id, text);
}

export async function shareText(title, text) {
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, text, dialogTitle: title });
  } catch {
    try { await navigator.clipboard.writeText(text); toast('Receipt copied. Paste it in WhatsApp or email.'); }
    catch { toast("Couldn't share on this phone.", 'error'); }
  }
}

export function plateSheet(b, after = () => render({ quiet: true })) {
  const el = sheet(`<h2>Check in without the QR</h2><p class="sm muted mt">Type the number plate on the car. It must match the booking${b.vehicle ? '' : ' (this booking has no plate, so scan the QR pass instead)'}.</p>
    <label class="field mt"><span>Number plate on the car</span><input class="input mono" name="plate" autocapitalize="characters" placeholder="e.g. LEA-4821"></label>
    <button class="btn green block mt" data-ok>Check in</button>`);
  el.querySelector('[data-ok]').onclick = e => busy(e.currentTarget, async () => {
    await api(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { plate: el.querySelector('input').value } });
    closeSheet(); toast(`Checked in: bay ${b.stall}. The bill starts now.`); after();
  });
}

export function reportSheet(ctx = {}) {
  const el = sheet(`<h2>Report a problem</h2><form class="stack mt">
    <label class="field"><span>What happened?</span><select class="input" name="category">
      ${['Bay was taken', 'Gate or QR problem', 'Payment or bill', 'Safety or security', 'App problem', 'Other'].map(c => `<option>${c}</option>`).join('')}</select></label>
    <label class="field"><span>Details</span><textarea class="input" name="message" maxlength="1000" required></textarea></label>
    <button class="btn primary block">Send to admin</button></form>`);
  el.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (!f.message.trim()) return toast('Please write what happened.', 'error');
    busy(e.target.querySelector('button'), async () => { await api('/api/issues', { method: 'POST', body: { ...ctx, ...f } }); closeSheet(); toast('Sent. The admin will reply in My reported problems.'); });
  };
}

export const driverRoutes = {
  find: Object.assign(find, { roles: D }),
  lot: Object.assign(lot, { roles: D }),
  map: Object.assign(mapScreen, { roles: D }),
  bookings: Object.assign(bookings, { roles: D }),
  booking: Object.assign(booking, { roles: ['driver', 'owner', 'admin', 'staff'] }),
};
