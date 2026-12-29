// Urdu: the screens are written in English; after each draw this swaps known texts for Urdu and turns the page right-to-left.
// shortcut: exact-text dictionary + a few patterns, so a new English text shows in English until it is added here.
import { store } from './api.js';

const UR = {
  // tabs and titles
  'Find': 'تلاش', 'Map': 'نقشہ', 'Bookings': 'بکنگز', 'Account': 'اکاؤنٹ', 'Home': 'ہوم', 'Lots': 'پارکنگز', 'Scan': 'اسکین',
  'Approvals': 'منظوریاں', 'Users': 'صارفین', 'Issues': 'مسائل', 'Find parking': 'پارکنگ تلاش کریں', 'My bookings': 'میری بکنگز',
  'Booking': 'بکنگ', 'Notifications': 'اطلاعات', 'Help': 'مدد', 'Admin': 'ایڈمن', 'My parking': 'میری پارکنگ', 'Scan QR pass': 'QR پاس اسکین کریں',
  'My reported problems': 'میری رپورٹ کردہ شکایات', 'Problem': 'مسئلہ',
  // login
  'Welcome to SMH ParkEase': 'SMH ParkEase میں خوش آمدید', 'Create your account': 'اپنا اکاؤنٹ بنائیں',
  'Find parking, book your bay, drive easy.': 'پارکنگ تلاش کریں، اپنی جگہ بک کریں، آرام سے چلائیں۔',
  'Book parking or list your own parking.': 'پارکنگ بک کریں یا اپنی پارکنگ شامل کریں۔',
  'Email': 'ای میل', 'Password': 'پاس ورڈ', 'Log in': 'لاگ اِن', 'Create account': 'اکاؤنٹ بنائیں', 'Full name': 'پورا نام',
  'New here? Create an account': 'نئے ہیں؟ اکاؤنٹ بنائیں', 'I already have an account': 'میرا اکاؤنٹ پہلے سے ہے',
  'Park my car': 'گاڑی پارک کرنی ہے', 'List my parking': 'اپنی پارکنگ شامل کریں', 'Phone (optional)': 'فون (اختیاری)',
  'Car number plate (optional)': 'گاڑی کا نمبر (اختیاری)', 'Try the demo (password demo123)': 'ڈیمو آزمائیں (پاس ورڈ demo123)',
  'Driver': 'ڈرائیور', 'Owner': 'مالک', 'Gate staff': 'گیٹ عملہ',
  // find
  'Park now near me': 'ابھی قریب ترین پارکنگ', 'Search by name or area': 'نام یا علاقے سے تلاش کریں', 'All cities': 'تمام شہر',
  'All': 'سب', 'Near me': 'میرے قریب', 'Favourites': 'پسندیدہ', 'Live': 'لائیو', 'EV charging': 'EV چارجنگ', 'Accessible': 'معذور افراد کے لیے',
  'free': 'خالی', 'Live sensors': 'لائیو سینسر', 'Parked now': 'ابھی پارک ہے', 'Next booking': 'اگلی بکنگ', 'Details': 'تفصیل',
  'Check out': 'چیک آؤٹ', 'How it works': 'یہ کیسے کام کرتا ہے', 'Pick a parking with free bays.': 'خالی جگہوں والی پارکنگ چنیں۔',
  'Choose your time and a green bay.': 'وقت اور سبز جگہ چنیں۔', 'Show your QR pass at the gate.': 'گیٹ پر اپنا QR پاس دکھائیں۔',
  'Check out when you leave.': 'جاتے وقت چیک آؤٹ کریں۔', 'No parking matches.': 'کوئی پارکنگ نہیں ملی۔',
  // lot + booking
  'Directions': 'راستہ', 'Call': 'کال', '1. When': '1۔ کب', '2. Bay': '2۔ جگہ', 'Arrive': 'آمد', 'Stay for': 'کتنی دیر',
  'Now': 'ابھی', 'In 30 min': '30 منٹ میں', 'In 1 hour': '1 گھنٹے میں', 'This evening 6:00': 'آج شام 6 بجے', 'Tomorrow 9:00': 'کل صبح 9 بجے',
  'Other time': 'دوسرا وقت', 'Date': 'تاریخ', 'Time': 'وقت', 'Change bay': 'جگہ بدلیں', 'Hide bays': 'جگہیں چھپائیں',
  'Best free bay, picked for you': 'آپ کے لیے بہترین خالی جگہ', 'Your choice': 'آپ کی پسند', 'Continue': 'آگے',
  'Free': 'خالی', 'Booked': 'بک شدہ', 'Taken': 'بھری ہوئی', 'Yours': 'آپ کی', 'Reviews': 'تبصرے',
  'Park here every day?': 'روزانہ یہاں پارک کرتے ہیں؟', 'Get pass': 'پاس لیں', 'Monthly pass': 'ماہانہ پاس', 'Full right now': 'ابھی جگہ نہیں',
  '3. Confirm and pay': '3۔ تصدیق اور ادائیگی', 'Parking': 'پارکنگ', 'Bay': 'جگہ', 'Until': 'تک', 'Rate': 'ریٹ',
  'Estimated total': 'اندازاً کل', 'Pay now (advance)': 'ابھی ادائیگی (ایڈوانس)', 'Car number plate': 'گاڑی کا نمبر', 'Pay with': 'ادائیگی بذریعہ',
  'JazzCash': 'جاز کیش', 'Easypaisa': 'ایزی پیسہ', 'Card': 'کارڈ', 'Back': 'واپس', 'Booked!': 'بک ہو گئی!', 'View booking': 'بکنگ دیکھیں',
  // bookings
  'Upcoming': 'آنے والی', 'Past': 'پچھلی', 'Passes': 'پاسز', 'Parked now ': 'ابھی پارک ہے', 'Completed': 'مکمل', 'Cancelled': 'منسوخ',
  'Live bill': 'لائیو بل', 'Time parked': 'پارکنگ کا وقت', 'Bill so far': 'اب تک کا بل', 'Advance paid': 'ادا شدہ ایڈوانس',
  'To pay at exit': 'نکلتے وقت ادائیگی', 'Time left': 'باقی وقت', 'Extend time': 'وقت بڑھائیں', 'Cancel booking': 'بکنگ منسوخ کریں',
  'Report a problem': 'مسئلہ رپورٹ کریں', 'Rate this parking': 'اس پارکنگ کو ریٹ کریں', 'Receipt': 'رسید', 'Share receipt': 'رسید شیئر کریں',
  'History': 'تاریخچہ', 'Car': 'گاڑی', 'Paid': 'ادا شدہ', 'Refunded': 'واپس', 'Fee': 'فیس', 'Refund': 'واپسی', 'Extend': 'بڑھائیں',
  'Check out and pay?': 'چیک آؤٹ اور ادائیگی؟', 'Pay now': 'ابھی ادا کریں', 'Refund to you': 'آپ کو واپسی', 'Bill': 'بل',
  'Show this QR pass at the gate.': 'یہ QR پاس گیٹ پر دکھائیں۔', 'Valid until': 'تاریخِ اختتام', 'Used': 'استعمال',
  // account
  'Your details': 'آپ کی تفصیلات', 'Name': 'نام', 'Phone': 'فون', 'Save': 'محفوظ کریں', 'Business name': 'کاروبار کا نام',
  'Help: how ParkEase works': 'مدد: ParkEase کیسے کام کرتا ہے', 'Change password': 'پاس ورڈ تبدیل کریں', 'Language': 'زبان',
  'Log out': 'لاگ آؤٹ', 'Demo tools': 'ڈیمو ٹولز', 'Reset demo data': 'ڈیمو ڈیٹا ری سیٹ کریں', 'Add': 'شامل کریں',
  'Remove access': 'رسائی ختم کریں', 'Give access': 'رسائی دیں', 'No notifications yet.': 'ابھی کوئی اطلاع نہیں۔',
  // owner / staff / admin
  "Today's arrivals": 'آج کی آمد', 'Bays right now': 'ابھی کی جگہیں', 'Today': 'آج', 'Add parking': 'پارکنگ شامل کریں',
  'Open for bookings': 'بکنگ کے لیے کھلی', 'Smart pricing': 'سمارٹ قیمت', 'Change': 'تبدیل کریں', 'Bays': 'جگہیں', 'Busy hours': 'مصروف اوقات',
  'Start camera': 'کیمرہ چلائیں', 'Walk-in car (no booking)': 'بغیر بکنگ گاڑی', 'Check booking': 'بکنگ چیک کریں',
  'Or type the booking ID': 'یا بکنگ نمبر لکھیں', 'Valid pass': 'درست پاس', 'Already checked in': 'پہلے ہی چیک اِن ہو چکی',
  'Check in and open gate': 'چیک اِن کریں اور گیٹ کھولیں', 'Scan another': 'ایک اور اسکین کریں', 'Check the plate': 'نمبر پلیٹ چیک کریں',
  'Walk-in car': 'بغیر بکنگ گاڑی', 'Start parking': 'پارکنگ شروع کریں', 'Number plate': 'نمبر پلیٹ', 'Valid monthly pass': 'درست ماہانہ پاس',
  'Approve': 'منظور کریں', 'Reject': 'مسترد کریں', 'Waiting': 'زیرِ انتظار', 'Open': 'کھلا', 'Closed': 'بند', 'Resolved': 'حل شدہ',
  'Upcoming ': 'آنے والی', 'Waiting for approval': 'منظوری کا انتظار', 'Approved': 'منظور شدہ', 'Rejected': 'مسترد',
  'Try again': 'دوبارہ کوشش کریں', 'Loading…': 'لوڈ ہو رہا ہے…', 'Please wait…': 'براہِ کرم انتظار کریں…',
};

// Texts with numbers in them.
const PATTERNS = [
  [/^(\d+) of (\d+) free$/, '$2 میں سے $1 خالی'],
  [/^Rs ([\d,]+)\/hour$/, '$1 روپے فی گھنٹہ'],
  [/^(\d+) h$/, '$1 گھنٹے'],
  [/^Until (\d\d:\d\d)$/, '$1 تک'],
  [/^(\d+) days left$/, '$1 دن باقی'],
  [/^Upcoming \((\d+)\)$/, 'آنے والی ($1)'],
  [/^Past \((\d+)\)$/, 'پچھلی ($1)'],
  [/^Today \((\d+)\)$/, 'آج ($1)'],
  [/^Pay Rs ([\d,]+) and book$/, '$1 روپے ادا کریں اور بک کریں'],
  [/^Pay Rs ([\d,]+)$/, '$1 روپے ادا کریں'],
  [/^Park now · next 2 hours · bay (.+)$/, 'ابھی پارک کریں · اگلے 2 گھنٹے · جگہ $1'],
  [/^Bay (.+)$/, 'جگہ $1'],
  [/^Hi, (.+)$/, 'السلام علیکم، $1'],
  [/^Welcome, (.+)!$/, 'خوش آمدید، $1!'],
];

export const lang = () => store.get('pe_lang') || 'en';

function tr(text) {
  const t = text.trim();
  if (!t) return null;
  if (UR[t]) return text.replace(t, UR[t]);
  for (const [re, out] of PATTERNS) if (re.test(t)) return text.replace(t, t.replace(re, out));
  return null;
}

function translate(root) {
  if (lang() !== 'ur' || !root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('.mono, input, textarea, [data-no-tr]')) continue;
    const u = tr(n.nodeValue);
    if (u) n.nodeValue = u;
  }
  root.querySelectorAll?.('[placeholder], [aria-label], [title]').forEach(el => {
    for (const a of ['placeholder', 'aria-label', 'title']) {
      const v = el.getAttribute(a), u = v && tr(v);
      if (u) el.setAttribute(a, u);
    }
  });
}

const observer = new MutationObserver(list => {
  for (const m of list) m.addedNodes.forEach(n => n.nodeType === 1 ? translate(n) : n.nodeType === 3 && n.parentElement && translate(n.parentElement));
});

export function setLang(l) {
  store.set('pe_lang', l === 'ur' ? 'ur' : null);
  const ur = l === 'ur';
  document.documentElement.lang = ur ? 'ur' : 'en';
  document.documentElement.dir = ur ? 'rtl' : 'ltr';
  observer.disconnect();
  if (ur) { translate(document.body); observer.observe(document.body, { childList: true, subtree: true }); }
}
