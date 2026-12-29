// First-time tutorial: a few cards per role, shown once per role on this phone, replayable from Account.
import { store } from './api.js';
import { ico, sheet, closeSheet } from './ui.js';

const TOURS = {
  driver: [
    ['car', 'Welcome to SMH ParkEase', 'Find a parking, book a bay, show your QR pass at the gate and pay when you leave. All payments in this app are simulated.'],
    ['search', 'Find', 'The green number on each parking is how many bays are free right now. Pick a city at the top, or tap Near me to sort by distance.'],
    ['zap', 'Park now near me', 'One tap books the nearest free bay for the next 2 hours and takes you straight to paying.'],
    ['ticket', 'Book in 3 steps', 'Choose when you arrive and how long you stay, keep the bay picked for you (or change it), then pay the Rs 100 advance with JazzCash, Easypaisa or card.'],
    ['qr', 'At the gate', 'Show your QR pass to the guard. Your bill starts when it is scanned. At the live parking, the sensor checks you in by itself.'],
    ['logout', 'Leaving', 'Tap Check out. You pay for every started 15 minutes; the advance comes off. Your phone reminds you before your time ends, with an Extend button.'],
    ['user', 'More in Bookings and Account', 'Bookings has your passes and receipts. Account has notifications, help, and Language: English or اردو.'],
  ],
  owner: [
    ['building', 'Welcome, parking owner', 'List your parking, watch bookings live, scan passes at the gate and see your takings. Payments are simulated.'],
    ['dashboard', 'Home', 'Cars parked now, today\'s arrivals, takings and the free bays at each of your parkings.'],
    ['building', 'Lots', 'Add a parking (the admin approves it first). Open one to change the price, turn on smart pricing, see busy hours, or add a walk-in car by tapping a free bay.'],
    ['qr', 'Scan', 'Scan the driver\'s QR pass and tap Check in. A typed booking number needs the car\'s plate. Monthly passes get a bay when you let them in.'],
    ['ticket', 'Bookings', 'Today, upcoming and past bookings at your parkings, and the monthly passes sold. Tap one to check a car in or out.'],
    ['users', 'Gate staff', 'In Account, add a login for each guard. Guards can scan and check cars in and out, but can\'t see your takings or change prices.'],
  ],
  staff: [
    ['shield', 'Welcome, gate staff', 'Your job in the app: check passes at the gate, let cars in, and record cars that come without a booking.'],
    ['qr', 'Scan a pass', 'Tap Start camera and point it at the QR pass. Green = check the plate and tap Check in. Red = do not let the car in.'],
    ['ticket', 'Monthly passes', 'Scan the pass, pick a free bay for the car, and tap Let in and open gate.'],
    ['car', 'Walk-in cars', 'For a car without a booking: Scan → Walk-in car, pick a bay, type the plate. The bill runs until the car leaves.'],
    ['logout', 'Cars leaving', 'Bookings → open the car → Check out. Walk-ins pay the amount shown in cash.'],
  ],
  admin: [
    ['shield', 'Welcome, admin', 'You look after the whole system: parkings, users and reported problems.'],
    ['dashboard', 'Home', 'Shortcuts to parkings waiting for approval and open issues, plus totals for every parking.'],
    ['checkCircle', 'Approvals', 'New parkings from owners wait here. Approve to show them to drivers, or reject.'],
    ['users', 'Users', 'Search anyone, change their role, or suspend an account. Suspending logs them out at once.'],
    ['flag', 'Issues', 'Problems drivers report. Set the status and reply; the driver is notified.'],
    ['refresh', 'Demo tools', 'Account → Demo tools resets all demo data. It asks for the reset PIN kept on the server.'],
  ],
};

const key = role => `pe_tour_${role}`;

export function maybeTour(role) {
  if (TOURS[role] && !store.get(key(role))) showTour(role);
}

export function showTour(role) {
  const steps = TOURS[role];
  if (!steps) return;
  let i = 0;
  const finish = () => store.set(key(role), true);
  const el = sheet('<div data-tour-body></div>', { onClose: finish });
  const draw = () => {
    const [icon, title, text] = steps[i], last = i === steps.length - 1;
    el.querySelector('[data-tour-body]').innerHTML = `
      <div class="between"><span class="xs muted" dir="ltr">${i + 1} / ${steps.length}</span><button class="btn" data-skip style="border:0;min-height:40px">${last ? '' : 'Skip'}</button></div>
      <div class="center mt"><div class="tour-icon">${ico(icon, 40)}</div><h2 class="mt">${title}</h2><p class="mt" aria-live="polite">${text}</p></div>
      <div class="tour-dots mt" aria-hidden="true">${steps.map((_, n) => `<i class="${n === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="row mt">${i ? '<button class="btn grow" data-prev>Back</button>' : ''}<button class="btn primary grow" data-next>${last ? 'Start using the app' : 'Next'}</button></div>`;
    el.querySelector('[data-skip]').onclick = () => closeSheet();
    el.querySelector('[data-prev]')?.addEventListener('click', () => { i--; draw(); });
    el.querySelector('[data-next]').onclick = () => { if (last) closeSheet(); else { i++; draw(); } };
    el.querySelector('[data-next]').focus({ preventScroll: true });
  };
  draw();
}
