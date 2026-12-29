// Phone reminders, scheduled on the phone itself (no push server needed).
// 15 min before arrival, and 10 min before the booked time ends with an "Extend 1 hour" button.
import { LocalNotifications } from '@capacitor/local-notifications';

const native = () => !!window.Capacitor?.isNativePlatform?.();
const MIN = 60000;
// Notification ids must be numbers: a stable hash of booking id + kind.
const nid = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) & 0x7fffffff;

let asked = false;

export async function setupReminders({ onExtend, onOpen }) {
  if (!native()) return;
  await LocalNotifications.registerActionTypes({ types: [{ id: 'ENDING', actions: [{ id: 'extend', title: 'Extend 1 hour' }] }] });
  LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
    const id = a.notification.extra?.bookingId;
    if (!id) return;
    if (a.actionId === 'extend') onExtend(id);
    else onOpen(id);
  });
}

export async function syncReminders(bookings, lang = 'en') {
  if (!native()) return;
  const now = Date.now();
  const ur = lang === 'ur';
  const list = [];
  for (const b of bookings) {
    if (b.status === 'confirmed' && b.start - 15 * MIN > now) {
      list.push({ id: nid(b.id + ':start'), schedule: { at: new Date(b.start - 15 * MIN), allowWhileIdle: true }, extra: { bookingId: b.id },
        title: ur ? 'پارکنگ 15 منٹ میں' : 'Parking in 15 minutes',
        body: ur ? `${b.lotName} · بے ${b.stall}۔ گیٹ پر QR پاس دکھائیں۔` : `${b.lotName} · bay ${b.stall}. Show your QR pass at the gate.` });
    }
    if ((b.status === 'confirmed' || b.status === 'active') && b.end - 10 * MIN > now) {
      list.push({ id: nid(b.id + ':end'), schedule: { at: new Date(b.end - 10 * MIN), allowWhileIdle: true }, extra: { bookingId: b.id }, actionTypeId: 'ENDING',
        title: ur ? 'وقت ختم ہونے میں 10 منٹ' : '10 minutes left',
        body: ur ? `${b.lotName} · بے ${b.stall}۔ وقت بڑھائیں یا چیک آؤٹ کریں۔` : `${b.lotName} · bay ${b.stall}. Extend or check out.` });
    }
  }
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
    if (!list.length) return;
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && !asked) { asked = true; perm = await LocalNotifications.requestPermissions(); }
    if (perm.display === 'granted') await LocalNotifications.schedule({ notifications: list });
  } catch (e) {
    console.warn('Reminders not scheduled:', e);
  }
}
