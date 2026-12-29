# SMH ParkEase shared server

One small Flask app and one SQLite file. Every phone logs in to this server, so all users see the same lots, bays and bookings. The ESP32 posts its sensor readings here too.

Everything about money is **simulated**. No real payments.

## Files

| File | What it is |
|---|---|
| `app.py` | The whole server (about 900 lines) |
| `seed.json` | Demo data: 14 users (incl. 2 gate staff), 2 monthly passes, and 4 weeks of generated booking history on reset; 24 lots in Lahore, Islamabad, Peshawar, Mardan, Nowshera, Swabi, Charsadda and Abbottabad (one is the live ESP32 lot), bookings, reviews, issues |
| `test_app.py` | 32 tests (about 11 s): logins, roles, gate staff, two phones booking the same bay, billing, no-shows, overstay, signed passes, walk-ins, monthly passes, busy hours, sensors and barrier, upgrading an old database |
| `wsgi_pythonanywhere.py` | Paste into PythonAnywhere's WSGI file |
| `requirements.txt` | Just Flask |
| `parkease.db` | Created on first start. **This is the data.** Never put it on GitHub |
| `backups/` | A copy of the database made once a day (newest 7 kept), and one before every demo reset. Download from PythonAnywhere's Files tab |

## Demo logins (password `demo123` for all)

| Email | Role |
|---|---|
| demo@parkease.pk | Driver (Ayesha) |
| hamza.r@example.com, fatima.n@example.com, danish.a@example.com | Drivers |
| owner@parkease.pk | Owner (Bilal, runs 5 lots and the live ESP32 lot) |
| sana.mallroad@parkease.pk, usman.dha@parkease.pk | Owners |
| imran.kpk@parkease.pk | Owner (Imran, Peshawar, Mardan, Nowshera and Charsadda lots) |
| faisal.isb@parkease.pk | Owner (Faisal, Islamabad, Swabi and Abbottabad lots) |
| zainab.a@example.com, shahid.m@example.com | Drivers (Peshawar, Mardan) |
| gate@parkease.pk | Gate staff for Bilal's parkings |
| gate.kpk@parkease.pk | Gate staff for Imran's parkings |
| admin@parkease.pk | Admin |

New people can sign up as a driver or an owner. Nobody can sign up as admin.

## Run it on your PC (for testing)

```
cd server
pip install -r requirements.txt
python app.py            # http://localhost:5000
python -m pytest -q      # needs: pip install pytest
```

## Put it online for free (PythonAnywhere)

1. Make a free **Beginner** account at pythonanywhere.com. Your username becomes the address: `https://USERNAME.pythonanywhere.com`.
2. Put this `server` folder in your GitHub repo (the Parkease repo is fine). `.gitignore` already keeps `parkease.db` out.
3. On PythonAnywhere open **Consoles → Bash** and run:
   ```
   git clone https://github.com/YOUR_GITHUB/Parkease.git
   pip install --user flask
   ```
4. Open the **Web** tab → **Add a new web app** → **Manual configuration** → the newest Python 3.
5. On the same Web tab, click the **WSGI configuration file** link. Delete everything in it and paste in `wsgi_pythonanywhere.py`. Put your username in the path. Save.
6. Click the green **Reload** button. Open `https://USERNAME.pythonanywhere.com/api/rev` and you should see `{"rev": 1, ...}`.
7. Put that address in the app (Settings → Server, in the next app update) and in the ESP32 sketch (`SERVER_URL`).

**Keep it alive:** free web apps stop after 1 month unless you log in and click **"Run until 1 month from today"** on the Web tab. Put a monthly reminder in your phone, and click it the week before the demo.

**Update the code later:** Bash console → `cd Parkease && git pull` → Web tab → Reload.

**Back up the data:** Files tab → `Parkease/server/parkease.db` → download.

## API (for the app)

Send `Authorization: Bearer <token>` on everything except login, register and the sensor routes.

| Method and path | Who | What |
|---|---|---|
| POST /api/auth/register | anyone | `{name,email,password,phone?,vehicle?,role: driver/owner}` → token |
| POST /api/auth/login | anyone | `{email,password}` → token (8 wrong tries = 15 min wait) |
| POST /api/auth/logout | logged in | ends this phone's session |
| GET, PATCH /api/me | logged in | profile, favourites, unread count; change name/phone/vehicle/password |
| GET /api/lots `?start=&hours=&scope=mine` | logged in | lots with free/reserved/occupied counts for that time |
| GET /api/lots/:id `?start=&hours=` | logged in | one lot with every bay and the reviews |
| POST /api/lots, PATCH /api/lots/:id | owner/admin | add (goes to admin for approval) or edit a lot |
| POST /api/lots/:id/stalls/:num | owner/admin | mark a bay available/occupied by hand |
| PUT, DELETE /api/favorites/:lotId | logged in | favourite on/off |
| POST /api/lots/:id/reviews | driver | 1–5 stars, after parking there |
| GET /api/bookings `?scope=lots` or `?scope=now` | logged in | my bookings; `now` = only upcoming and parked (small, for the phone's reminders); `lots` = bookings at the lots I run |
| POST /api/bookings | driver | `{lotId,stall,start,hours,vehicle?}`. Refused if the bay is taken |
| GET /api/bookings/:id | driver or lot owner | one booking with its history |
| POST /api/bookings/:id/cancel, /extend, /checkout | driver (cancel: also the lot owner) | `/extend` takes `{hours}`; an owner's cancel takes `{reason}` and is free for the driver |
| POST /api/bookings/:id/checkin | owner/admin | `{sig}` from the scanned QR pass, or `{plate}` matching the booking's car |
| GET, POST /api/issues, PATCH /api/issues/:id | all / admin | report a problem; the admin answers |
| GET /api/notifications, POST /api/notifications/read | logged in | messages for this user |
| GET /api/admin/stats | owner/admin | numbers for the dashboard |
| GET, POST /api/staff, PATCH /api/staff/:id | owner | the owner's gate staff: list, add `{name,email,password}`, `{status}` active/suspended |
| POST /api/walkins | owner/staff | `{lotId,stall,plate}`: car without a booking, bill runs until check-out, cash |
| GET, POST /api/passes | driver buys `{lotId,plate,method}`; owner/staff list theirs | 30-day monthly pass |
| POST /api/passes/:id/scan | owner/staff | `{sig}` checks the pass; `{sig, stall}` lets the car in: holds that bay (Rs 0 booking) until check-out, counts the visit, opens the live lot's barrier |
| GET /api/lots/:id/occupancy | owner/staff/admin | 7 x 24 grid: share of bays in use by weekday and hour, last 4 weeks |
| GET, PATCH /api/admin/users/:id | admin | list, suspend, change role |
| POST /api/admin/lots/:id/approval | admin | approve or reject a new lot |
| POST /api/admin/reset | admin | `{pin}` = `PARKEASE_RESET_PIN`; puts the demo data back (everyone logs in again) |
| GET /api/rev | anyone | a number that goes up on every change, and `demo` (show the demo buttons). Phones check it every few seconds |
| POST /api/update | ESP32 | `{"device_key": "...", "slots": [0,1,0,0]}`. Reply `{"open_gate": true}` once after a check-in or check-out at the live lot. A bay that fills checks in its booking; a bay that empties checks it out |
| GET /api/slots, /api/events | anyone | live bays and sensor history for the hardware dashboard |

## Rules the server enforces (same as the app)

- Payment method: JazzCash, Easypaisa or card, all simulated.
- Advance Rs 100 at booking (simulated). At exit you pay for every started 15 minutes; the advance comes off and any extra is refunded.
- Free cancel more than 1 hour before arrival; Rs 20 fee within the hour; Rs 50 after the arrival time.
- No check-in 30 minutes after arrival = no-show: Rs 50 fee, bay released.
- Two bookings can never overlap on one bay, even when two phones press Book at the same moment.
- A checked-in car holds its bay until check-out, even after its booked time ends (the bill keeps running and the driver is told once).
- An owner or admin cancelling a booking never charges the driver.
- QR passes carry a signature. A typed booking number only checks in if the car's plate matches.
- A QR pass can be checked in once, from 30 minutes before arrival.
- Smart pricing (Pakistan time): peak 8–10 and 17–20 +25%, weekend +10%, night 22–6 −20%.

## Settings (in the PythonAnywhere WSGI file)

| Variable | What it does |
|---|---|
| `PARKEASE_DEVICE_KEY` | Key the ESP32, simulator and Uno bridge must send |
| `PARKEASE_ALLOW_RESET` | `"1"` = demo mode (demo buttons on the login screen). `"0"` after the presentation |
| `PARKEASE_RESET_PIN` | Needed to reset the demo data. No PIN set = reset refused |
| `PARKEASE_HISTORY` | `"0"` skips the 4 weeks of generated history on reset (the tests use this) |

The WSGI file holds the key and the PIN, so it is kept out of GitHub (see `.gitignore`).
