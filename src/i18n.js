// Urdu: the screens are written in English; after each draw this swaps known texts for Urdu and turns the page right-to-left.
// shortcut: exact-text dictionary + a few patterns, so a new English text shows in English until it is added here.
import { store } from './api.js';

const UR = {
  // reports
  'Reports': 'رپورٹس', 'Reports and export': 'رپورٹس اور ایکسپورٹ', "Today's shift report": 'آج کی شفٹ رپورٹ', 'Today': 'آج', '7 days': '7 دن', '30 days': '30 دن',
  'This month': 'اس مہینے', 'Last month': 'پچھلے مہینے', 'All time': 'شروع سے اب تک', 'Custom': 'اپنی مرضی', 'From': 'سے', 'To': 'تک', 'Filters': 'فلٹر',
  'Parking': 'پارکنگ', 'City': 'شہر', 'Status': 'حالت', 'Payment': 'ادائیگی', 'All statuses': 'تمام حالتیں', 'All payments': 'تمام ادائیگیاں',
  'All owners': 'تمام مالکان', 'All my parking': 'میری تمام پارکنگز', 'Completed': 'مکمل', 'Upcoming': 'آنے والی', 'Cancelled': 'منسوخ',
  'Earnings': 'آمدنی', 'Spent': 'خرچ', 'Refunds': 'واپسی', 'Walk-ins': 'بغیر بکنگ گاڑیاں', 'Pass entries': 'پاس سے داخلے',
  'Monthly passes sold': 'فروخت شدہ ماہانہ پاس', 'Monthly passes bought': 'خریدے گئے ماہانہ پاس', 'Pass sales': 'پاس کی فروخت', 'Pass cost': 'پاس کا خرچ',
  'Earnings per day': 'روزانہ آمدنی', 'Spent per day': 'روزانہ خرچ', 'Earnings per month': 'ماہانہ آمدنی', 'Spent per month': 'ماہانہ خرچ',
  'Per parking': 'ہر پارکنگ کا حساب', 'Export CSV': 'CSV ایکسپورٹ', 'Export PDF': 'PDF ایکسپورٹ', 'Latest bookings': 'تازہ ترین بکنگز',
  'No bookings match.': 'کوئی بکنگ نہیں ملی۔', 'No bookings in this range.': 'اس مدت میں کوئی بکنگ نہیں۔',
  'Earnings, bookings and per-parking totals as CSV or PDF': 'آمدنی، بکنگز اور ہر پارکنگ کا حساب CSV یا PDF میں',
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
  'Driver': 'ڈرائیور', 'Owner': 'مالک', 'Gate': 'گیٹ', 'Gate staff': 'گیٹ عملہ',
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
  'Walk-in car': 'بغیر بکنگ گاڑی', 'Let in and open gate': 'اندر آنے دیں اور گیٹ کھولیں', 'Bay for this car': 'اس گاڑی کی جگہ', 'Start parking': 'پارکنگ شروع کریں', 'Number plate': 'نمبر پلیٹ', 'Valid monthly pass': 'درست ماہانہ پاس',
  'Approve': 'منظور کریں', 'Reject': 'مسترد کریں', 'Waiting': 'زیرِ انتظار', 'Open': 'کھلا', 'Closed': 'بند', 'Resolved': 'حل شدہ',
  'Upcoming ': 'آنے والی', 'Waiting for approval': 'منظوری کا انتظار', 'Approved': 'منظور شدہ', 'Rejected': 'مسترد',
  'Find a parking, book a bay, show your QR pass at the gate and pay when you leave. All payments in this app are simulated.': 'پارکنگ تلاش کریں، جگہ بک کریں، گیٹ پر اپنا QR پاس دکھائیں اور جاتے وقت ادائیگی کریں۔ اس ایپ میں تمام ادائیگیاں فرضی (ڈیمو) ہیں۔',
  'The green number on each parking is how many bays are free right now. Pick a city at the top, or tap Near me to sort by distance.': 'ہر پارکنگ پر سبز نمبر بتاتا ہے کہ ابھی کتنی جگہیں خالی ہیں۔ اوپر سے شہر چنیں، یا فاصلے کے لحاظ سے ترتیب کے لیے "میرے قریب" دبائیں۔',
  'One tap books the nearest free bay for the next 2 hours and takes you straight to paying.': 'ایک ٹیپ سے قریب ترین خالی جگہ اگلے 2 گھنٹے کے لیے بک ہو جاتی ہے اور آپ سیدھے ادائیگی پر پہنچ جاتے ہیں۔',
  'Book in 3 steps': '3 مراحل میں بکنگ',
  'Choose when you arrive and how long you stay, keep the bay picked for you (or change it), then pay the Rs 100 advance with JazzCash, Easypaisa or card.': 'آمد کا وقت اور دورانیہ چنیں، آپ کے لیے چنی گئی جگہ رکھیں (یا بدلیں)، پھر جاز کیش، ایزی پیسہ یا کارڈ سے 100 روپے ایڈوانس ادا کریں۔',
  'At the gate': 'گیٹ پر',
  'Show your QR pass to the guard. Your bill starts when it is scanned. At the live parking, the sensor checks you in by itself.': 'گارڈ کو اپنا QR پاس دکھائیں۔ اسکین ہوتے ہی بل شروع ہو جاتا ہے۔ لائیو پارکنگ پر سینسر خود آپ کو چیک اِن کر دیتا ہے۔',
  'Leaving': 'روانگی',
  'Tap Check out. You pay for every started 15 minutes; the advance comes off. Your phone reminds you before your time ends, with an Extend button.': 'چیک آؤٹ دبائیں۔ ہر شروع ہونے والے 15 منٹ کی ادائیگی ہوتی ہے؛ ایڈوانس منہا ہو جاتا ہے۔ وقت ختم ہونے سے پہلے فون یاد دہانی کراتا ہے، "وقت بڑھائیں" بٹن کے ساتھ۔',
  'More in Bookings and Account': 'بکنگز اور اکاؤنٹ میں مزید',
  'Bookings has your passes and receipts. Account has notifications, help, and Language: English or اردو.': 'بکنگز میں آپ کے پاس اور رسیدیں ہیں۔ اکاؤنٹ میں اطلاعات، مدد اور زبان: English یا اردو۔',
  'Welcome, parking owner': 'خوش آمدید، پارکنگ مالک',
  'List your parking, watch bookings live, scan passes at the gate and see your takings. Payments are simulated.': 'اپنی پارکنگ شامل کریں، بکنگز براہِ راست دیکھیں، گیٹ پر پاس اسکین کریں اور اپنی آمدنی دیکھیں۔ ادائیگیاں فرضی ہیں۔',
  "Cars parked now, today's arrivals, takings and the free bays at each of your parkings.": 'ابھی کھڑی گاڑیاں، آج کی آمد، آمدنی اور آپ کی ہر پارکنگ کی خالی جگہیں۔',
  'Add a parking (the admin approves it first). Open one to change the price, turn on smart pricing, see busy hours, or add a walk-in car by tapping a free bay.': 'پارکنگ شامل کریں (پہلے ایڈمن منظوری دیتا ہے)۔ کسی پارکنگ کو کھول کر قیمت بدلیں، سمارٹ قیمت چلائیں، مصروف اوقات دیکھیں، یا خالی جگہ پر ٹیپ کر کے بغیر بکنگ گاڑی شامل کریں۔',
  "Scan the driver's QR pass and tap Check in. A typed booking number needs the car's plate. Monthly passes get a bay when you let them in.": 'ڈرائیور کا QR پاس اسکین کریں اور چیک اِن دبائیں۔ لکھے ہوئے بکنگ نمبر کے لیے گاڑی کی نمبر پلیٹ ضروری ہے۔ ماہانہ پاس والی گاڑی کو اندر آتے وقت جگہ دی جاتی ہے۔',
  'Today, upcoming and past bookings at your parkings, and the monthly passes sold. Tap one to check a car in or out.': 'آپ کی پارکنگز کی آج، آنے والی اور پچھلی بکنگز، اور فروخت شدہ ماہانہ پاس۔ گاڑی چیک اِن یا آؤٹ کرنے کے لیے ٹیپ کریں۔',
  "In Account, add a login for each guard. Guards can scan and check cars in and out, but can't see your takings or change prices.": 'اکاؤنٹ میں ہر گارڈ کا لاگ اِن بنائیں۔ گارڈ اسکین اور گاڑیاں چیک اِن/آؤٹ کر سکتے ہیں، مگر آپ کی آمدنی نہیں دیکھ سکتے نہ قیمت بدل سکتے ہیں۔',
  'Welcome, gate staff': 'خوش آمدید، گیٹ عملہ',
  'Your job in the app: check passes at the gate, let cars in, and record cars that come without a booking.': 'ایپ میں آپ کا کام: گیٹ پر پاس چیک کرنا، گاڑیوں کو اندر آنے دینا، اور بغیر بکنگ آنے والی گاڑیاں درج کرنا۔',
  'Scan a pass': 'پاس اسکین کریں',
  'Tap Start camera and point it at the QR pass. Green = check the plate and tap Check in. Red = do not let the car in.': 'کیمرہ چلائیں اور QR پاس کی طرف کریں۔ سبز = نمبر پلیٹ چیک کر کے چیک اِن دبائیں۔ سرخ = گاڑی کو اندر نہ آنے دیں۔',
  'Monthly passes': 'ماہانہ پاس',
  'Scan the pass, pick a free bay for the car, and tap Let in and open gate.': 'پاس اسکین کریں، گاڑی کے لیے خالی جگہ چنیں، اور "اندر آنے دیں اور گیٹ کھولیں" دبائیں۔',
  'Walk-in cars': 'بغیر بکنگ گاڑیاں',
  'For a car without a booking: Scan → Walk-in car, pick a bay, type the plate. The bill runs until the car leaves.': 'بغیر بکنگ گاڑی کے لیے: اسکین ← بغیر بکنگ گاڑی، جگہ چنیں، نمبر پلیٹ لکھیں۔ گاڑی جانے تک بل چلتا رہتا ہے۔',
  'Cars leaving': 'جانے والی گاڑیاں',
  'Bookings → open the car → Check out. Walk-ins pay the amount shown in cash.': 'بکنگز ← گاڑی کھولیں ← چیک آؤٹ۔ بغیر بکنگ گاڑیاں دکھائی گئی رقم نقد ادا کرتی ہیں۔',
  'Welcome, admin': 'خوش آمدید، ایڈمن',
  'You look after the whole system: parkings, users and reported problems.': 'آپ پورے نظام کی دیکھ بھال کرتے ہیں: پارکنگز، صارفین اور رپورٹ شدہ مسائل۔',
  'Shortcuts to parkings waiting for approval and open issues, plus totals for every parking.': 'منظوری کی منتظر پارکنگز اور کھلے مسائل کے شارٹ کٹ، اور ہر پارکنگ کے مجموعی اعداد۔',
  'New parkings from owners wait here. Approve to show them to drivers, or reject.': 'مالکان کی نئی پارکنگز یہاں انتظار کرتی ہیں۔ ڈرائیوروں کو دکھانے کے لیے منظور کریں، یا مسترد کریں۔',
  'Search anyone, change their role, or suspend an account. Suspending logs them out at once.': 'کسی کو بھی تلاش کریں، کردار بدلیں، یا اکاؤنٹ معطل کریں۔ معطل کرنے سے وہ فوراً لاگ آؤٹ ہو جاتے ہیں۔',
  'Problems drivers report. Set the status and reply; the driver is notified.': 'ڈرائیوروں کے رپورٹ کردہ مسائل۔ حیثیت مقرر کریں اور جواب دیں؛ ڈرائیور کو اطلاع مل جاتی ہے۔',
  'Account → Demo tools resets all demo data. It asks for the reset PIN kept on the server.': 'اکاؤنٹ ← ڈیمو ٹولز سے تمام ڈیمو ڈیٹا ری سیٹ ہوتا ہے۔ یہ سرور پر محفوظ ری سیٹ PIN مانگتا ہے۔',
  'Next': 'آگے',
  'Skip': 'چھوڑیں',
  'Start using the app': 'ایپ استعمال کرنا شروع کریں',
  'Restart tutorial': 'تعارف دوبارہ دیکھیں',
  'Try again': 'دوبارہ کوشش کریں', 'Loading…': 'لوڈ ہو رہا ہے…', 'Please wait…': 'براہِ کرم انتظار کریں…',
};

// Texts with numbers in them.
const PATTERNS = [
  [/^Showing 20 of ([\d,]+)\. Export to get them all\.$/, '$1 میں سے 20 دکھائی گئیں۔ سب کے لیے ایکسپورٹ کریں۔'],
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
