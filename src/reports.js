// Reports: totals, a daily chart and a per-parking breakdown for a date range, exported as CSV or PDF.
// The server decides what each role may see; this screen only picks the range and filters.
import { api } from './api.js';
import { state, render } from './app.js';
import { esc, ico, rs, when, toast, busy, badge, dateInput } from './ui.js';

const DAY = 864e5;
const RANGES = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['last', 'Last month'], ['all', 'All time'], ['custom', 'Custom']];
const STATUSES = [['', 'All statuses'], ['completed', 'Completed'], ['active', 'Parked now'], ['confirmed', 'Upcoming'], ['cancelled', 'Cancelled']];
const METHODS = [['', 'All payments'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['card', 'Card'], ['online', 'Online'], ['walk-in', 'Cash (walk-in)'], ['pass', 'Monthly pass']];
const METHOD_NAME = Object.fromEntries(METHODS.slice(1));
const f = { range: '30d', from: '', to: '', lot: '', owner: '', city: '', status: '', method: '' }; // kept while the app is open

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function rangeOf(key, now = new Date(), from = '', to = '') {
  const today = startOfDay(now), tomorrow = today + DAY;
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  switch (key) {
    case 'today': return [today, tomorrow];
    case '7d': return [today - 6 * DAY, tomorrow];
    case '30d': return [today - 29 * DAY, tomorrow];
    case 'month': return [m0, new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()];
    case 'last': return [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), m0];
    case 'custom': {
      const a = from ? new Date(from + 'T00:00').getTime() : today - 29 * DAY;
      const b = to ? new Date(to + 'T00:00').getTime() + DAY : tomorrow;
      return a < b ? [a, b] : [b - DAY, a + DAY];
    }
    default: return [0, tomorrow + 400 * DAY]; // all time, upcoming bookings included
  }
}

function query() {
  const [from, to] = rangeOf(f.range, new Date(), f.from, f.to);
  const p = new URLSearchParams({ from, to });
  for (const k of ['lot', 'owner', 'city', 'status', 'method']) if (f[k]) p.set(k, f[k]);
  return p.toString();
}

const select = (name, opts, label) => `<label class="field grow" style="min-width:140px"><span>${label}</span><select class="input" data-f="${name}">
  ${opts.map(([v, t]) => `<option value="${esc(v)}" ${f[name] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

// Bars for each day; long ranges are grouped by month so the chart stays readable.
export function series(perDay) {
  if (perDay.length <= 62) return perDay.map(d => ({ label: d.day.slice(5), ...d }));
  const by = {};
  for (const d of perDay) { const k = d.day.slice(0, 7); by[k] = by[k] || { label: k, bookings: 0, earnings: 0 }; by[k].bookings += d.bookings; by[k].earnings += d.earnings; }
  return Object.values(by);
}

function chart(perDay) {
  const s = series(perDay);
  if (!s.length) return '<div class="empty">No bookings in this range.</div>';
  const max = Math.max(1, ...s.map(d => d.earnings));
  const w = Math.max(6, Math.min(28, Math.floor(300 / s.length)));
  return `<div class="report-chart" role="img" aria-label="Earnings per ${s[0].label.length > 5 ? 'month' : 'day'}, highest ${rs(max)}">
    ${s.map(d => `<div class="bar" style="width:${w}px" title="${esc(d.label)}: ${rs(d.earnings)}, ${d.bookings} bookings"><i style="height:${Math.max(2, d.earnings / max * 100)}%"></i></div>`).join('')}</div>
    <div class="between xs muted"><span>${esc(s[0].label)}</span><span>Highest ${rs(max)}</span><span>${esc(s[s.length - 1].label)}</span></div>`;
}

async function reportsScreen() {
  const role = state.me.role;
  const r = await api('/api/reports?' + query());
  const s = r.summary, o = r.options;
  const spent = role === 'driver';
  const filters = [
    role === 'owner' && o.lots?.length > 1 ? select('lot', [['', 'All my parking'], ...o.lots.map(l => [l.id, l.name])], 'Parking') : '',
    role === 'admin' ? select('owner', [['', 'All owners'], ...o.owners.map(x => [x.id, `${x.name} · ${x.business}`])], 'Owner') : '',
    role === 'admin' ? select('city', [['', 'All cities'], ...o.cities.map(c => [c, c])], 'City') : '',
    select('status', STATUSES, 'Status'), select('method', METHODS, 'Payment'),
  ].join('');
  return {
    title: 'Reports', back: true,
    html: `
      ${role === 'staff' ? `<div class="banner">Today's shift log for ${esc(state.me.name)}: every car in and out at your parking since midnight.</div>`
        : `<div class="chips" role="group" aria-label="Date range">${RANGES.map(([k, t]) => `<button class="chip" data-range="${k}" aria-pressed="${f.range === k}">${t}</button>`).join('')}</div>
      ${f.range === 'custom' ? `<div class="row mt"><label class="field grow"><span>From</span><input class="input" type="date" data-from value="${esc(f.from || dateInput(r.start))}"></label>
        <label class="field grow"><span>To</span><input class="input" type="date" data-to value="${esc(f.to || dateInput(r.end - 1))}"></label></div>` : ''}`}
      <details class="card mt" ${['lot', 'owner', 'city', 'status', 'method'].some(k => f[k]) ? 'open' : ''}><summary class="b">Filters</summary>
        <div class="row mt" style="flex-wrap:wrap">${filters}</div></details>
      <p class="xs muted mt" dir="ltr" style="text-align:start">${f.range !== 'all' || role === 'staff' ? `${new Date(r.start).toLocaleDateString('en-GB')} – ${new Date(r.end - 1).toLocaleDateString('en-GB')}` : 'All time'}</p>
      <div class="stats mt">
        <div class="stat"><span class="xs muted">Bookings</span><b>${s.bookings}</b></div>
        <div class="stat"><span class="xs muted">${spent ? 'Spent' : 'Earnings'}</span><b>${rs(s.earnings)}</b></div>
        <div class="stat"><span class="xs muted">Refunds</span><b>${rs(s.refunds)}</b></div>
        <div class="stat"><span class="xs muted">Cancelled</span><b>${s.cancelled}</b></div>
        ${spent ? '' : `<div class="stat"><span class="xs muted">Walk-ins</span><b>${s.walkIns}</b></div>
        <div class="stat"><span class="xs muted">Pass entries</span><b>${s.passEntries}</b></div>`}
        ${role === 'staff' ? '' : `<div class="stat"><span class="xs muted">Monthly passes ${spent ? 'bought' : 'sold'}</span><b>${s.passesSold}</b></div>
        <div class="stat"><span class="xs muted">Pass ${spent ? 'cost' : 'sales'}</span><b>${rs(s.passSales)}</b></div>`}
      </div>
      <h2 class="mt">${spent ? 'Spent' : 'Earnings'} per ${series(r.perDay).length && series(r.perDay)[0].label.length > 5 ? 'month' : 'day'}</h2>
      <div class="card mt">${chart(r.perDay)}</div>
      ${r.perLot.length ? `<h2 class="mt">Per parking</h2><div class="card mt">${r.perLot.map(l => `<div class="between sm" style="min-height:36px">
        <span class="grow ellipsis">${esc(l.name)}${l.city ? ` <span class="muted">· ${esc(l.city)}</span>` : ''}</span><span class="muted" style="margin:0 10px">${l.bookings}</span><b>${rs(l.earnings)}</b></div>`).join('')}</div>` : ''}
      <div class="row mt"><button class="btn primary grow" data-csv>${ico('download')} Export CSV</button><button class="btn grow" data-pdf>${ico('download')} Export PDF</button></div>
      <p class="xs muted mt">CSV opens in Excel and has every booking. The PDF has the totals, the chart, the per-parking list and ${r.rowCount > r.rowLimit ? `the newest ${r.rowLimit} of ${r.rowCount.toLocaleString()} bookings` : 'every booking'}. All money is simulated.</p>
      <h2 class="mt">Latest bookings</h2>
      <div class="list mt">${r.rows.slice(0, 20).map(b => `<div class="card"><div class="between"><b class="mono sm">${esc(b.id)}</b>${badge(b.status)}</div>
        <p class="sm" style="margin-top:4px">${esc(b.lotName)} · bay ${esc(b.stall)} · ${esc(b.vehicle || '—')}</p>
        <div class="between xs muted" style="margin-top:2px;gap:10px"><span style="min-width:0">${when(b.start)}${spent ? '' : ' · ' + esc(b.userName)} · ${esc(METHOD_NAME[b.method] || b.method)}</span><b style="white-space:nowrap">${rs(b.paid)}</b></div></div>`).join('')
        || '<div class="empty">No bookings match.</div>'}</div>
      ${r.rowCount > 20 ? `<p class="xs muted center mt">Showing 20 of ${r.rowCount.toLocaleString()}. Export to get them all.</p>` : ''}`,
    after(page) {
      page.querySelectorAll('[data-range]').forEach(b => b.onclick = () => { f.range = b.dataset.range; render({ quiet: true }); });
      page.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { f[el.dataset.f] = el.value; render({ quiet: true }); });
      const from = page.querySelector('[data-from]'), to = page.querySelector('[data-to]');
      if (from) from.onchange = to.onchange = () => { f.from = from.value; f.to = to.value; render({ quiet: true }); };
      const name = ext => `ParkEase-${role}-report-${f.range === 'all' && role !== 'staff' ? 'all-time' : `${dateInput(r.start)}-to-${dateInput(r.end - 1)}`}.${ext}`;
      page.querySelector('[data-csv]').onclick = e => busy(e.currentTarget, async () => {
        const csv = await api('/api/reports?' + query() + '&format=csv', { text: true, timeout: 120000 });
        await saveAndShare(name('csv'), csv, 'text/csv');
      });
      page.querySelector('[data-pdf]').onclick = e => busy(e.currentTarget, async () => {
        const doc = await buildPdf(r, role);
        await saveAndShare(name('pdf'), doc.output('datauristring').split(',')[1], 'application/pdf', true);
      });
    },
  };
}

async function buildPdf(r, role) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 40, s = r.summary, spent = role === 'driver';
  const money = n => 'Rs ' + Math.round(n || 0).toLocaleString('en-PK');
  const range = f.range !== 'all' || state.me.role === 'staff' ? `${new Date(r.start).toLocaleDateString('en-GB')} - ${new Date(r.end - 1).toLocaleDateString('en-GB')}` : 'All time';
  doc.setFillColor(11, 27, 58).rect(0, 0, W, 70, 'F');
  doc.setTextColor(255).setFont('helvetica', 'bold').setFontSize(18).text('SMH ParkEase report', M, 32);
  doc.setFont('helvetica', 'normal').setFontSize(10).text(`${state.me.name} (${role === 'staff' ? 'gate staff' : role})  |  ${range}  |  made ${new Date().toLocaleString('en-GB')}`, M, 52);
  doc.setTextColor(20);
  const boxes = [['Bookings', String(s.bookings)], [spent ? 'Spent' : 'Earnings', money(s.earnings)], ['Refunds', money(s.refunds)], ['Cancelled', String(s.cancelled)],
    ...(spent ? [] : [['Walk-ins', String(s.walkIns)], ['Pass entries', String(s.passEntries)]]),
    ...(role === 'staff' ? [] : [[`Passes ${spent ? 'bought' : 'sold'}`, String(s.passesSold)], [`Pass ${spent ? 'cost' : 'sales'}`, money(s.passSales)]])];
  const bw = (W - 2 * M - 30) / 4;
  boxes.forEach(([k, v], i) => {
    const x = M + (i % 4) * (bw + 10), y = 90 + Math.floor(i / 4) * 58;
    doc.setDrawColor(220).setFillColor(246, 248, 252).roundedRect(x, y, bw, 48, 6, 6, 'FD');
    doc.setFontSize(9).setTextColor(110).text(k, x + 10, y + 17);
    doc.setFontSize(14).setTextColor(20).setFont('helvetica', 'bold').text(v, x + 10, y + 37).setFont('helvetica', 'normal');
  });
  let y = 90 + Math.ceil(boxes.length / 4) * 58 + 16;
  // chart
  const pts = series(r.perDay);
  doc.setFontSize(12).setFont('helvetica', 'bold').text(`${spent ? 'Spent' : 'Earnings'} per ${pts[0]?.label.length > 5 ? 'month' : 'day'}`, M, y).setFont('helvetica', 'normal');
  y += 10;
  const ch = 120, cw = W - 2 * M;
  if (pts.length) {
    const max = Math.max(1, ...pts.map(p => p.earnings)), step = cw / pts.length;
    doc.setDrawColor(220).line(M, y + ch, M + cw, y + ch);
    doc.setFillColor(20, 99, 255);
    pts.forEach((p, i) => { const h = Math.max(1, p.earnings / max * ch); doc.rect(M + i * step + step * 0.15, y + ch - h, step * 0.7, h, 'F'); });
    doc.setFontSize(8).setTextColor(110).text(pts[0].label, M, y + ch + 12).text(pts[pts.length - 1].label, M + cw, y + ch + 12, { align: 'right' })
      .text(`highest ${money(max)}`, M + cw, y - 2, { align: 'right' });
  } else doc.setFontSize(10).setTextColor(110).text('No bookings in this range.', M, y + 20);
  doc.setTextColor(20);
  y += ch + 30;
  const head = { fillColor: [11, 27, 58], textColor: 255, fontStyle: 'bold' };
  if (r.perLot.length) {
    doc.setFontSize(12).setFont('helvetica', 'bold').text('Per parking', M, y).setFont('helvetica', 'normal');
    autoTable(doc, { startY: y + 8, margin: { left: M, right: M }, headStyles: head, styles: { fontSize: 9 },
      head: [['Parking', 'City', 'Bookings', spent ? 'Spent' : 'Earnings']], body: r.perLot.map(l => [l.name, l.city || '', l.bookings, money(l.earnings)]),
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } } });
    y = doc.lastAutoTable.finalY + 24;
  }
  if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = M; }
  doc.setFontSize(12).setFont('helvetica', 'bold').text(r.rowCount > r.rowLimit ? `Bookings (newest ${r.rowLimit} of ${r.rowCount.toLocaleString()}; the CSV export has all)` : 'Bookings', M, y).setFont('helvetica', 'normal');
  autoTable(doc, { startY: y + 8, margin: { left: M, right: M }, headStyles: head, styles: { fontSize: 7.5, cellPadding: 3 },
    head: [['Booking', 'Date', 'Parking', 'Bay', 'Car', ...(spent ? [] : ['Driver']), 'Payment', 'Status', 'Paid']],
    body: r.rows.map(b => [b.id, new Date(b.start).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }), b.lotName, b.stall, b.vehicle || '',
      ...(spent ? [] : [b.userName]), METHOD_NAME[b.method] || b.method, b.status, money(b.paid)]),
    columnStyles: { [spent ? 7 : 8]: { halign: 'right' } } });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i).setFontSize(8).setTextColor(130)
      .text('Demo data. All payments are simulated.', M, doc.internal.pageSize.getHeight() - 20)
      .text(`Page ${i} of ${pages}`, W - M, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  return doc;
}

// Phone: save in Documents/SMH ParkEase, then open the share sheet. Browser: a normal download.
async function saveAndShare(name, data, mime, base64 = false) {
  if (!window.Capacitor?.isNativePlatform?.()) {
    const blob = base64 ? new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: mime }) : new Blob([data], { type: mime });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return toast(`Downloaded ${name}`);
  }
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const file = { path: `SMH ParkEase/${name}`, data, recursive: true, ...(base64 ? {} : { encoding: Encoding.UTF8 }) };
  let uri, saved = true;
  try {
    await Filesystem.requestPermissions().catch(() => {}); // only Android 9-10 ask; newer phones need no permission
    uri = (await Filesystem.writeFile({ ...file, directory: Directory.Documents })).uri;
  } catch {
    saved = false; // no access to Documents: keep a private copy so sharing still works
    uri = (await Filesystem.writeFile({ ...file, directory: Directory.Cache })).uri;
  }
  toast(saved ? `Saved to Documents › SMH ParkEase › ${name}` : "Couldn't save to Documents. Use Share to keep the file.", saved ? '' : 'error');
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title: name, files: [uri], dialogTitle: 'Send or save the report' });
  } catch { /* share sheet closed */ }
}

export const reportRoutes = { reports: reportsScreen };
