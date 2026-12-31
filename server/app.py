"""SMH ParkEase shared server: one Flask app + one SQLite file, shared by every phone.

Phones log in, get a token, and send it as  Authorization: Bearer <token>.
The ESP32 still posts to /api/update with its device_key (same format as before).
All money is simulated. Times are milliseconds since 1970 (the same as JavaScript Date.now()).
"""
import hashlib, hmac, json, math, os, secrets, sqlite3, time
from functools import wraps
from flask import Flask, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

HERE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("PARKEASE_DB", os.path.join(HERE, "parkease.db"))
DEVICE_KEY = os.environ.get("PARKEASE_DEVICE_KEY", "parking-demo-123")
ADMIN_RESET = os.environ.get("PARKEASE_ALLOW_RESET", "1") == "1"  # demo mode: demo buttons on the login screen
RESET_PIN = os.environ.get("PARKEASE_RESET_PIN", "")  # wiping all data also needs this PIN, so a demo admin login can't do it
ORIGINS = set(os.environ.get("PARKEASE_ORIGINS", "https://localhost,capacitor://localhost,http://localhost,http://localhost:5173,http://localhost:4173").split(","))
LIVE_LOT = "lot-esp32"
MIN, HOUR, DAY = 60_000, 3_600_000, 86_400_000
BILL = dict(slab=15, advance=100, no_show_min=30, no_show_fee=50, late_cancel_fee=20)
TOKEN_DAYS = 30

os.environ.setdefault("TZ", "Asia/Karachi")  # peak hours and the times in messages use Pakistan time
time.tzset()
app = Flask(__name__)
now_ms = lambda: int(time.time() * 1000)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT, role TEXT NOT NULL CHECK(role IN('driver','owner','admin','staff')),
  vehicle TEXT DEFAULT '', business TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', pass_hash TEXT NOT NULL, created INTEGER NOT NULL,
  employer_id TEXT REFERENCES users(id));
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lots(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), data TEXT NOT NULL, approval TEXT NOT NULL DEFAULT 'pending',
  active INTEGER NOT NULL DEFAULT 1, smart_pricing INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS stalls(lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE, num TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'available',
  ev INTEGER DEFAULT 0, accessible INTEGER DEFAULT 0, updated INTEGER, PRIMARY KEY(lot_id, num));
CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), lot_id TEXT NOT NULL REFERENCES lots(id), stall TEXT NOT NULL,
  start INTEGER NOT NULL, end INTEGER NOT NULL, rate INTEGER NOT NULL, total INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, refunded INTEGER NOT NULL DEFAULT 0,
  cancel_fee INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'online', payment_status TEXT NOT NULL, status TEXT NOT NULL, checked_in INTEGER,
  checked_out INTEGER, vehicle TEXT DEFAULT '', txn_ref TEXT DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS bookings_stall ON bookings(lot_id, stall, start, end);
CREATE INDEX IF NOT EXISTS bookings_user ON bookings(user_id);
CREATE TABLE IF NOT EXISTS booking_events(id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, at INTEGER NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), text TEXT DEFAULT '', created INTEGER NOT NULL, UNIQUE(lot_id, user_id));
CREATE TABLE IF NOT EXISTS favorites(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE, PRIMARY KEY(user_id, lot_id));
CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), lot_id TEXT, booking_id TEXT, category TEXT NOT NULL,
  message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', admin_note TEXT DEFAULT '', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sensor_events(id INTEGER PRIMARY KEY AUTOINCREMENT, stall TEXT NOT NULL, occupied INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passes(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), lot_id TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  plate TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, price INTEGER NOT NULL, method TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0,
  last_used INTEGER, created INTEGER NOT NULL);
"""


# ---------------------------------------------------------------- database
def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)  # autocommit; writes use explicit BEGIN IMMEDIATE
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
        g.db.execute("PRAGMA busy_timeout=10000")
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop("db", None)
    if d is not None:
        d.close()


class Tx:
    """BEGIN IMMEDIATE ... COMMIT: two phones booking the same bay at once are handled one after the other."""
    def __enter__(self):
        db().execute("BEGIN IMMEDIATE")
        return db()

    def __exit__(self, exc, *_):
        db().execute("ROLLBACK" if exc else "COMMIT")
        if not exc:
            bump()


def bump():
    # Phones poll /api/rev; when this number changes they reload what they show.
    db().execute("INSERT INTO meta(k,v) VALUES('rev','1') ON CONFLICT(k) DO UPDATE SET v=CAST(v AS INTEGER)+1")


def q(sql, *args):
    return db().execute(sql, args).fetchall()


def q1(sql, *args):
    return db().execute(sql, args).fetchone()


BACKUPS = os.path.join(os.path.dirname(DB_PATH), "backups")


def snapshot(force=False):
    """Copy the database to backups/ once a day (keeps the newest 7). The free host has no scheduled tasks,
    so this runs from normal requests. Download them from PythonAnywhere's Files tab."""
    last = q1("SELECT v FROM meta WHERE k='last_backup'")
    if not force and last and now_ms() - int(last[0]) < DAY:
        return
    os.makedirs(BACKUPS, exist_ok=True)
    dest = sqlite3.connect(os.path.join(BACKUPS, time.strftime("parkease-%Y-%m-%d-%H%M.db")))
    db().backup(dest)
    dest.close()
    for old in sorted(f for f in os.listdir(BACKUPS) if f.endswith(".db"))[:-7]:
        os.remove(os.path.join(BACKUPS, old))
    db().execute("INSERT OR REPLACE INTO meta VALUES('last_backup', ?)", (str(now_ms()),))


def migrate(con):
    """Databases made before gate staff existed: rebuild the users table with the 'staff' role and employer_id."""
    row = con.execute("SELECT sql FROM sqlite_master WHERE name='users'").fetchone()
    if not row or "'staff'" in row[0]:
        return
    new_sql = SCHEMA.split("CREATE TABLE IF NOT EXISTS users", 1)[1].split(";", 1)[0]
    con.execute("PRAGMA foreign_keys=OFF")
    con.execute("CREATE TABLE users_new" + new_sql)
    con.execute("INSERT INTO users_new(id,name,email,phone,role,vehicle,business,status,pass_hash,created) "
                "SELECT id,name,email,phone,role,vehicle,business,status,pass_hash,created FROM users")
    con.execute("DROP TABLE users")
    con.execute("ALTER TABLE users_new RENAME TO users")
    con.commit()


def history(con, d, t):
    """Four weeks of finished demo bookings, busier at 9-11 and 17-20 and at weekends, so owners' charts and takings mean something."""
    import random
    rnd = random.Random(42)
    if os.environ.get("PARKEASE_HISTORY", "1") != "1":
        return
    # One hidden, locked account holds the fake history, so the demo logins keep only their hand-made bookings.
    con.execute("INSERT INTO users(id,name,email,phone,role,status,pass_hash,created) VALUES('u-history','Other drivers (demo history)',"
                "'history@parkease.invalid','','driver','suspended',?,?)", (generate_password_hash(secrets.token_hex(16)), t - 60 * DAY))
    lt = time.localtime(t / 1000)
    midnight = t - (lt.tm_hour * 3600 + lt.tm_min * 60 + lt.tm_sec) * 1000
    weights = [1, 1, 1, 1, 1, 2, 4, 7, 10, 12, 11, 9, 8, 8, 7, 7, 9, 12, 13, 11, 7, 4, 2, 1]
    rows, n = [], 0
    for l in d["lots"]:
        if l["approvalStatus"] != "approved":
            continue
        bays = [s[0] for s in l["stalls"]]
        for day in range(1, 29):
            base = midnight - day * DAY
            weekend = time.localtime(base / 1000).tm_wday >= 5
            # about 3 visits per bay a day (more at weekends): busiest hours land around 60-80% full
            for _ in range(min(220, round(len(bays) * (3.4 if weekend else 2.8)))):
                n += 1
                hour = rnd.choices(range(24), weights)[0]
                start = base + hour * HOUR + rnd.randrange(0, 46) * MIN
                dur = rnd.choice([1, 2, 2, 2, 3, 3, 4, 5])
                cancelled = rnd.random() < 0.06
                total = l["price"] * dur
                car = f"{rnd.choice(['LEA', 'LEB', 'LEC', 'PSH', 'IDP', 'MRD', 'RIK', 'KHI'])}-{rnd.randrange(100, 9999)}"
                rows.append((f"PK-2026-H{n:05d}", "u-history", l["id"], rnd.choice(bays), start, start + dur * HOUR, l["price"], total,
                             20 if cancelled else total, 80 if cancelled and total >= 100 else 0, 20 if cancelled else 0, rnd.choice(["jazzcash", "easypaisa", "card"]),
                             "refunded-sim" if cancelled else "paid-sim", "cancelled" if cancelled else "completed",
                             None if cancelled else start + 4 * MIN, None if cancelled else start + dur * HOUR - rnd.randrange(0, 20) * MIN, car, "", start - HOUR))
    con.executemany("INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)


def init_db(reset=False):
    con = sqlite3.connect(DB_PATH)
    con.execute("PRAGMA journal_mode=WAL")
    if reset:
        for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            con.execute(f"DROP TABLE IF EXISTS {t}")
    migrate(con)
    con.executescript(SCHEMA)
    if not con.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        seed(con)
    con.commit()
    con.close()


def seed(con):
    """Load seed.json (the same demo data as the app). Its times are relative to now."""
    d = json.load(open(os.path.join(HERE, "seed.json"), encoding="utf-8"))
    t = now_ms()
    pw = generate_password_hash("demo123")
    for u in d["users"]:
        con.execute("INSERT INTO users(id,name,email,phone,role,vehicle,business,status,pass_hash,created,employer_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)", (u["id"], u["name"], u["email"], u["phone"], u["role"], u["vehicle"], u["business"], u["status"], pw, t + u["created"], u.get("employerId")))
    for l in d["lots"]:
        data = {k: v for k, v in l.items() if k not in ("id", "ownerId", "stalls", "approvalStatus", "price", "created", "smartPricing")}
        smart = l.get("smartPricing", l["id"] in ("lot-1", "lot-4"))
        con.execute("INSERT INTO lots VALUES(?,?,?,?,1,?,?,?)", (l["id"], l["ownerId"], json.dumps(data, ensure_ascii=False), l["approvalStatus"], int(smart), l["price"], t + l["created"]))
        con.executemany("INSERT INTO stalls VALUES(?,?,?,?,?,?)", [(l["id"], s[0], s[1], s[2], s[3], t) for s in l["stalls"]])
    for b in d["bookings"]:
        con.execute("INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            b["id"], b["userId"], b["lotId"], b["stall"], t + b["start"], t + b["end"], b["rate"], b["total"], b["paid"], b["refunded"], b["cancelFee"],
            b["method"], b["paymentStatus"], b["status"], None if b["checkedIn"] is None else t + b["checkedIn"],
            t + b["end"] if b["status"] == "completed" else None, b["vehicle"], b["txnRef"], t + b["created"]))
        con.executemany("INSERT INTO booking_events(booking_id,at,text) VALUES(?,?,?)", [(b["id"], t + h[0], h[1]) for h in b["history"]])
    for r in d["reviews"]:
        con.execute("INSERT INTO reviews VALUES(?,?,?,?,?,?)", (r["id"], r["lotId"], r["userId"], r["rating"], r["text"], t + r["created"]))
    con.executemany("INSERT INTO favorites VALUES(?,?)", d["favorites"])
    for i in d["issues"]:
        con.execute("INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?)", (i["id"], i["userId"], i["lotId"], i["bookingId"], i["category"], i["message"], i["status"], i["adminNote"], t + i["created"]))
    for p in d.get("passes", []):
        con.execute("INSERT INTO passes VALUES(?,?,?,?,?,?,?,?,?,?,?)", (p["id"], p["userId"], p["lotId"], p["plate"], t + p["start"], t + p["end"], p["price"], p["method"],
                    p["uses"], t + p["lastUsed"], t + p["start"]))
    for n in d["notifications"]:
        con.execute("INSERT INTO notifications(user_id,text,at,read) VALUES(?,?,?,?)", (n["userId"], n["text"], t + n["at"], n["read"]))
    history(con, d, t)
    con.execute("INSERT OR REPLACE INTO meta VALUES('rev','1')")
    con.execute("INSERT OR REPLACE INTO meta VALUES('secret',?)", (secrets.token_hex(16),))
    con.execute("INSERT OR REPLACE INTO meta VALUES('seeded',?)", (str(t),))


# ---------------------------------------------------------------- helpers
class ApiError(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.msg, self.code = msg, code


@app.errorhandler(ApiError)
def api_error(e):
    return jsonify(error=e.msg), e.code


@app.errorhandler(404)
def not_found(_):
    return jsonify(error="Not found"), 404


@app.errorhandler(500)
def server_error(_):
    return jsonify(error="Server error. Please try again."), 500


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Send a JSON object.")
    return data


def text(data, key, maxlen=200, required=True):
    v = str(data.get(key) or "").strip()
    if required and not v:
        raise ApiError(f"'{key}' is required.")
    if len(v) > maxlen:
        raise ApiError(f"'{key}' is too long (max {maxlen}).")
    return v


def num(data, key, lo, hi):
    try:
        v = float(data.get(key))
    except (TypeError, ValueError):
        raise ApiError(f"'{key}' must be a number.")
    if not (lo <= v <= hi) or math.isnan(v):
        raise ApiError(f"'{key}' must be between {lo} and {hi}.")
    return v


def new_id(prefix):
    return f"{prefix}-{secrets.token_hex(4)}"


def notify(user_id, msg):
    db().execute("INSERT INTO notifications(user_id,text,at) VALUES(?,?,?)", (user_id, msg, now_ms()))


def log(bid, msg):
    db().execute("INSERT INTO booking_events(booking_id,at,text) VALUES(?,?,?)", (bid, now_ms(), msg))


def rs(n):
    return f"Rs {int(n):,}"


@app.after_request
def cors(resp):
    origin = request.headers.get("Origin", "")
    # Phones send a Bearer token (no cookies), so a fixed list of app origins is enough.
    if origin in ORIGINS or origin.endswith(".github.io"):
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, PUT, DELETE, OPTIONS"
        resp.headers["Access-Control-Max-Age"] = "86400"
    return resp


@app.before_request
def preflight():
    if request.method == "OPTIONS":
        return "", 204


# ---------------------------------------------------------------- auth
_fails = {}  # shortcut: in-memory login throttle, fine for one PythonAnywhere worker; move to the DB if you run several


def throttle(key, fail=False, limit=8):
    t = now_ms()
    hits = [x for x in _fails.get(key, []) if t - x < 15 * MIN]
    if fail:
        hits.append(t)
    _fails[key] = hits
    if len(hits) >= limit:
        raise ApiError("Too many wrong passwords. Wait 15 minutes and try again.", 429)


def user_json(u):
    return dict(id=u["id"], name=u["name"], email=u["email"], phone=u["phone"], role=u["role"], vehicle=u["vehicle"], business=u["business"], status=u["status"],
                created=u["created"], employerId=u["employer_id"])


def boss(u=None):
    """The owner whose lots this user runs: an owner runs their own, gate staff run their employer's."""
    u = u or g.user
    return u["id"] if u["role"] == "owner" else u["employer_id"] if u["role"] == "staff" else None


def runs_lot(owner_id, u=None):
    u = u or g.user
    return u["role"] == "admin" or (owner_id is not None and owner_id == boss(u))


def make_session(user_id):
    token = secrets.token_urlsafe(32)
    db().execute("DELETE FROM sessions WHERE expires<?", (now_ms(),))
    db().execute("INSERT INTO sessions VALUES(?,?,?)", (hashlib.sha256(token.encode()).hexdigest(), user_id, now_ms() + TOKEN_DAYS * DAY))
    return token


def auth(*roles):
    def wrap(fn):
        @wraps(fn)
        def inner(*a, **kw):
            h = request.headers.get("Authorization", "")
            if not h.startswith("Bearer "):
                raise ApiError("Please log in.", 401)
            row = q1("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?", hashlib.sha256(h[7:].encode()).hexdigest(), now_ms())
            if not row:
                raise ApiError("Your session has ended. Please log in again.", 401)
            if row["status"] != "active":
                raise ApiError("This account is suspended. Contact the admin.", 403)
            if roles and row["role"] not in roles:
                raise ApiError("You don't have permission to do this.", 403)
            g.user = row
            sweep()
            return fn(*a, **kw)
        return inner
    return wrap


@app.post("/api/auth/register")
def register():
    d = body()
    name, email = text(d, "name", 80), text(d, "email", 120).lower()
    pw = str(d.get("password") or "")
    role = d.get("role", "driver")
    if "@" not in email or "." not in email.split("@")[-1]:
        raise ApiError("Enter a valid email address.")
    if len(pw) < 6:
        raise ApiError("Password must be at least 6 characters.")
    if role not in ("driver", "owner"):
        raise ApiError("You can sign up as a driver or a parking owner.")
    if q1("SELECT 1 FROM users WHERE email=?", email):
        raise ApiError("An account with this email already exists. Log in instead.", 409)
    uid = new_id("u")
    with Tx():
        db().execute("INSERT INTO users(id,name,email,phone,role,vehicle,business,status,pass_hash,created) VALUES(?,?,?,?,?,?,?,?,?,?)", (uid, name, email, text(d, "phone", 30, False), role, text(d, "vehicle", 20, False).upper(),
                     name + " Parking Co." if role == "owner" else "", "active", generate_password_hash(pw), now_ms()))
        notify(uid, f"Welcome to SMH ParkEase, {name.split()[0]}!")
        token = make_session(uid)
    return jsonify(token=token, user=user_json(q1("SELECT * FROM users WHERE id=?", uid))), 201


@app.post("/api/auth/login")
def login():
    d = body()
    email, pw = text(d, "email", 120).lower(), str(d.get("password") or "")
    ip = request.headers.get("X-Real-IP") or (request.access_route or [request.remote_addr or ""])[0]  # PythonAnywhere passes the caller's address here
    key = email + "|" + ip
    throttle(key)
    throttle(email, limit=30)
    u = q1("SELECT * FROM users WHERE email=?", email)
    if not u or not check_password_hash(u["pass_hash"], pw):
        throttle(key, fail=True)
        throttle(email, fail=True, limit=30)
        raise ApiError("Wrong email or password.", 401)
    if u["status"] != "active":
        raise ApiError("This account is suspended. Contact the admin.", 403)
    _fails.pop(key, None)
    with Tx():
        token = make_session(u["id"])
    return jsonify(token=token, user=user_json(u))


@app.post("/api/auth/logout")
@auth()
def logout():
    with Tx():
        db().execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(request.headers["Authorization"][7:].encode()).hexdigest(),))
    return jsonify(ok=True)


@app.get("/api/me")
@auth()
def me():
    favs = [r[0] for r in q("SELECT lot_id FROM favorites WHERE user_id=?", g.user["id"])]
    unread = q1("SELECT COUNT(*) FROM notifications WHERE user_id=? AND read=0", g.user["id"])[0]
    return jsonify(user=user_json(g.user), favorites=favs, unread=unread)


@app.patch("/api/me")
@auth()
def update_me():
    d = body()
    fields = {k: text(d, k, n, k == "name") for k, n in (("name", 80), ("phone", 30), ("vehicle", 20), ("business", 80)) if k in d}
    if "vehicle" in fields:
        fields["vehicle"] = fields["vehicle"].upper()
    if "password" in d:
        if not check_password_hash(g.user["pass_hash"], str(d.get("currentPassword") or "")):
            raise ApiError("Your current password is wrong.", 403)
        if len(str(d["password"])) < 6:
            raise ApiError("New password must be at least 6 characters.")
        fields["pass_hash"] = generate_password_hash(str(d["password"]))
    if not fields:
        raise ApiError("Nothing to change.")
    with Tx():
        db().execute(f"UPDATE users SET {', '.join(k + '=?' for k in fields)} WHERE id=?", (*fields.values(), g.user["id"]))
    return jsonify(user=user_json(q1("SELECT * FROM users WHERE id=?", g.user["id"])))


# ---------------------------------------------------------------- lots and bays
def price_factor(smart, start):
    if not smart:
        return 1.0, []
    lt = time.localtime(start / 1000)
    parts = []
    if 8 <= lt.tm_hour < 10 or 17 <= lt.tm_hour < 20:
        parts.append(("Peak hours", 0.25))
    if lt.tm_hour >= 22 or lt.tm_hour < 6:
        parts.append(("Off-peak night discount", -0.2))
    if lt.tm_wday >= 5:
        parts.append(("Weekend", 0.1))
    return 1 + sum(p[1] for p in parts), [p[0] for p in parts]


LIVE = ("confirmed", "active")
# A checked-in car holds its bay until check-out. Past its end time we can't know when it leaves,
# so it blocks any window that starts within the next hour (shortcut: fixed 1 h guess; use sensor data when every lot has sensors).
HELD = "((status='confirmed' AND end>?) OR (status='active' AND MAX(end, ?)>?))"


def held_args(start):
    return (start, now_ms() + HOUR, start)


def stall_states(lot_id, start, end):
    """available / reserved / occupied for each bay, for the time window start..end."""
    rows = q("SELECT num, state, ev, accessible FROM stalls WHERE lot_id=? ORDER BY num", lot_id)
    books = q(f"SELECT stall, checked_in, user_id FROM bookings WHERE lot_id=? AND start<? AND {HELD}", lot_id, end, *held_args(start))
    by = {}
    for b in books:
        by.setdefault(b["stall"], []).append(b)
    out, soon = [], start < now_ms() + HOUR  # a car parked now only blocks windows that start within the hour
    for r in rows:
        ov = by.get(r["num"], [])
        st = "occupied" if (soon and r["state"] == "occupied") or any(b["checked_in"] for b in ov) else "reserved" if ov else "available"
        out.append(dict(num=r["num"], state=st, ev=bool(r["ev"]), accessible=bool(r["accessible"]), mine=any(b["user_id"] == g.user["id"] for b in ov)))
    return out


def lot_json(r, start=None, end=None, with_stalls=False):
    start = start or now_ms()
    end = end or start + HOUR
    stalls = stall_states(r["id"], start, end)
    rating = q1("SELECT AVG(rating), COUNT(*) FROM reviews WHERE lot_id=?", r["id"])
    f, parts = price_factor(r["smart_pricing"], start)
    out = dict(json.loads(r["data"]), id=r["id"], ownerId=r["owner_id"], approval=r["approval"], active=bool(r["active"]), smartPricing=bool(r["smart_pricing"]),
               price=r["price"], priceNow=round(r["price"] * f), priceParts=parts, live=r["id"] == LIVE_LOT, monthly=monthly_price(r),
               rating=round(rating[0], 1) if rating[0] else None, reviews=rating[1],
               total=len(stalls), available=sum(s["state"] == "available" for s in stalls),
               reserved=sum(s["state"] == "reserved" for s in stalls), occupied=sum(s["state"] == "occupied" for s in stalls))
    if with_stalls:
        out["stalls"] = stalls
    return out


def get_lot(lot_id, manage=False):
    r = q1("SELECT * FROM lots WHERE id=?", lot_id)
    u = g.user
    if not r or (r["approval"] != "approved" and not runs_lot(r["owner_id"])):
        raise ApiError("Parking location not found.", 404)
    if manage and u["role"] != "admin" and r["owner_id"] != u["id"]:
        raise ApiError("Only the owner of this parking can change it.", 403)
    return r


def window():
    a = request.args
    try:
        start = int(a.get("start") or now_ms())
        hours = max(1.0, min(24.0, float(a.get("hours") or 1)))
    except ValueError:
        raise ApiError("'start' and 'hours' must be numbers.")
    return start, int(start + hours * HOUR)


@app.get("/api/lots")
@auth()
def lots():
    u = g.user
    scope = request.args.get("scope")  # 'mine' = an owner's own lots (any approval state)
    if scope == "mine" and u["role"] in ("owner", "admin", "staff"):
        rows = q("SELECT * FROM lots WHERE owner_id=? OR ?='admin' ORDER BY created", boss(u), u["role"])
    else:
        rows = q("SELECT * FROM lots WHERE approval='approved' AND active=1 ORDER BY created")
    s, e = window()
    return jsonify(lots=[lot_json(r, s, e) for r in rows])


@app.get("/api/lots/<lot_id>")
@auth()
def lot_detail(lot_id):
    r = get_lot(lot_id)
    s, e = window()
    out = lot_json(r, s, e, with_stalls=True)
    out["reviewList"] = [dict(id=x["id"], rating=x["rating"], text=x["text"], created=x["created"], userName=x["name"], mine=x["user_id"] == g.user["id"])
                         for x in q("SELECT r.*, u.name FROM reviews r JOIN users u ON u.id=r.user_id WHERE lot_id=? ORDER BY r.created DESC LIMIT 30", lot_id)]
    return jsonify(lot=out)


LOT_FIELDS = dict(name=80, tag=60, city=40, area=80, address=160, type=30, openTime=5, closeTime=5, hoursLabel=40, security=160, contact=30, gateNote=200)


def lot_data(d, old=None):
    data = dict(old or {})
    for k, n in LOT_FIELDS.items():
        if k in d or old is None:
            data[k] = text(d, k, n, k in ("name", "address"))
    for k in ("open24", "ev", "accessible"):
        if k in d:
            data[k] = bool(d[k])
    if "lat" in d or old is None:
        data["lat"], data["lng"] = num(d, "lat", -90, 90), num(d, "lng", -180, 180)
        data["entrance"] = {"lat": data["lat"], "lng": data["lng"]}
    return data


@app.post("/api/lots")
@auth("owner", "admin")
def create_lot():
    d = body()
    data = lot_data(d)
    count, price = int(num(d, "stalls", 1, 200)), int(num(d, "price", 10, 5000))
    lid = new_id("lot")
    prefix = (text(d, "prefix", 2, False) or data["name"][0]).upper()
    data.update(prefix=prefix, ratingBase=4.0)
    with Tx():
        db().execute("INSERT INTO lots VALUES(?,?,?,?,1,0,?,?)", (lid, g.user["id"], json.dumps(data, ensure_ascii=False),
                     "approved" if g.user["role"] == "admin" else "pending", price, now_ms()))
        db().executemany("INSERT INTO stalls VALUES(?,?,?,0,0,?)", [(lid, f"{prefix}{i:02d}", "available", now_ms()) for i in range(1, count + 1)])
        for a in q("SELECT id FROM users WHERE role='admin'"):
            notify(a["id"], f"New parking waiting for approval: {data['name']}.")
    return jsonify(lot=lot_json(q1("SELECT * FROM lots WHERE id=?", lid))), 201


@app.patch("/api/lots/<lot_id>")
@auth("owner", "admin")
def update_lot(lot_id):
    r = get_lot(lot_id, manage=True)
    d = body()
    sets, args = ["data=?"], [json.dumps(lot_data(d, json.loads(r["data"])), ensure_ascii=False)]
    if "price" in d:
        sets.append("price=?"); args.append(int(num(d, "price", 10, 5000)))
    for k, col in (("active", "active"), ("smartPricing", "smart_pricing")):
        if k in d:
            sets.append(f"{col}=?"); args.append(1 if d[k] else 0)
    with Tx():
        db().execute(f"UPDATE lots SET {', '.join(sets)} WHERE id=?", (*args, lot_id))
    return jsonify(lot=lot_json(q1("SELECT * FROM lots WHERE id=?", lot_id)))


@app.post("/api/lots/<lot_id>/stalls/<num_>")
@auth("owner", "admin")
def set_stall(lot_id, num_):
    """Owner marks a bay occupied/available by hand (e.g. a car parked without booking). Not for the live ESP32 lot."""
    get_lot(lot_id, manage=True)
    state = body().get("state")
    if state not in ("available", "occupied"):
        raise ApiError("state must be 'available' or 'occupied'.")
    if lot_id == LIVE_LOT:
        raise ApiError("This lot's bays are set by the live sensors.")
    with Tx():
        if not db().execute("UPDATE stalls SET state=?, updated=? WHERE lot_id=? AND num=?", (state, now_ms(), lot_id, num_)).rowcount:
            raise ApiError("Bay not found.", 404)
    return jsonify(ok=True)


@app.post("/api/admin/lots/<lot_id>/approval")
@auth("admin")
def approve_lot(lot_id):
    r = get_lot(lot_id)
    status = body().get("status")
    if status not in ("approved", "rejected", "pending"):
        raise ApiError("status must be approved, rejected or pending.")
    with Tx():
        db().execute("UPDATE lots SET approval=? WHERE id=?", (status, lot_id))
        notify(r["owner_id"], f"Your parking {json.loads(r['data'])['name']} was {status} by the admin.")
    return jsonify(ok=True)


@app.put("/api/favorites/<lot_id>")
@auth()
def add_fav(lot_id):
    get_lot(lot_id)
    with Tx():
        db().execute("INSERT OR IGNORE INTO favorites VALUES(?,?)", (g.user["id"], lot_id))
    return jsonify(ok=True)


@app.delete("/api/favorites/<lot_id>")
@auth()
def del_fav(lot_id):
    with Tx():
        db().execute("DELETE FROM favorites WHERE user_id=? AND lot_id=?", (g.user["id"], lot_id))
    return jsonify(ok=True)


@app.post("/api/lots/<lot_id>/reviews")
@auth("driver")
def review(lot_id):
    get_lot(lot_id)
    d = body()
    if not q1("SELECT 1 FROM bookings WHERE user_id=? AND lot_id=? AND status='completed'", g.user["id"], lot_id):
        raise ApiError("You can review a parking after you have parked there.", 403)
    with Tx():
        db().execute("INSERT INTO reviews VALUES(?,?,?,?,?,?) ON CONFLICT(lot_id,user_id) DO UPDATE SET rating=excluded.rating, text=excluded.text, created=excluded.created",
                     (new_id("rv"), lot_id, g.user["id"], int(num(d, "rating", 1, 5)), text(d, "text", 500, False), now_ms()))
    return jsonify(ok=True)


# ---------------------------------------------------------------- bookings
def bill(b, t=None):
    """Pay-as-you-park: Rs (rate*15/60) for every started 15 minutes since arrival; the advance comes off."""
    t = t or now_ms()
    frm = min(b["checked_in"] or b["start"], b["start"])
    block = b["rate"] * BILL["slab"] / 60
    total = round(max(1, math.ceil((t - frm) / MIN / BILL["slab"])) * block)
    return dict(total=total, block=block, paid=b["paid"], due=max(0, total - b["paid"]), refund=max(0, b["paid"] - total),
                mins=max(0, (t - frm) // MIN), left=math.ceil((b["end"] - t) / MIN))


def cancel_quote(b, t=None):
    t = t or now_ms()
    if b["status"] in ("cancelled", "completed"):
        return dict(allowed=False, reason=f"This booking is already {b['status']}.")
    if b["checked_in"]:
        return dict(allowed=False, reason="Your car is checked in. Use Check out to end your session.")
    if t > b["start"]:
        fee = min(BILL["no_show_fee"], b["paid"])
        return dict(allowed=True, fee=fee, refund=b["paid"] - fee, rule=f"Arrival time passed: {rs(fee)} no-show fee, the rest of the advance is refunded.")
    if b["start"] - t < HOUR:
        fee = min(BILL["late_cancel_fee"], b["paid"])
        return dict(allowed=True, fee=fee, refund=b["paid"] - fee, rule=f"Within 1 hour of arrival: {rs(fee)} fee, the rest of the advance is refunded.")
    return dict(allowed=True, fee=0, refund=b["paid"], rule="Free cancellation: more than 1 hour before arrival. Full advance refunded.")


METHODS = {"jazzcash": "JazzCash", "easypaisa": "Easypaisa", "card": "card", "online": "online payment", "cash": "cash", "walk-in": "cash at exit", "pass": "monthly pass"}


def pay_method(d):
    m = d.get("method") or "jazzcash"
    if m not in ("jazzcash", "easypaisa", "card"):
        raise ApiError("Pay with JazzCash, Easypaisa or card.")
    return m


def pass_sig(bid):
    """Short signature printed in the QR pass, so a pass can't be guessed from the booking number."""
    return hmac.new(secret().encode(), bid.encode(), hashlib.sha256).hexdigest()[:12]


def secret():
    if "secret" not in g:
        r = q1("SELECT v FROM meta WHERE k='secret'")
        if not r:  # databases made before signed passes: create the key once
            db().execute("INSERT OR IGNORE INTO meta VALUES('secret', ?)", (secrets.token_hex(16),))
            r = q1("SELECT v FROM meta WHERE k='secret'")
        g.secret = r[0]
    return g.secret


def plate(v):
    return "".join(ch for ch in str(v or "").upper() if ch.isalnum())


def booking_json(b, history=False):
    lot = q1("SELECT data FROM lots WHERE id=?", b["lot_id"])
    out = dict(id=b["id"], userId=b["user_id"], lotId=b["lot_id"], lotName=json.loads(lot["data"])["name"] if lot else "", stall=b["stall"], start=b["start"], end=b["end"],
               rate=b["rate"], total=b["total"], paid=b["paid"], refunded=b["refunded"], cancelFee=b["cancel_fee"], method=b["method"], paymentStatus=b["payment_status"],
               status=b["status"], checkedIn=b["checked_in"], checkedOut=b["checked_out"], vehicle=b["vehicle"], txnRef=b["txn_ref"], created=b["created"],
               bill=bill(b) if b["status"] == "active" else None, cancel=cancel_quote(b) if b["status"] == "confirmed" else None)
    if "user_name" in b.keys():
        out["userName"] = b["user_name"]
    if b["method"] == "walk-in":
        out.update(walkIn=True, userName="Walk-in · " + b["vehicle"])
    if lot:
        d = json.loads(lot["data"])
        out.update(lotLat=d.get("lat"), lotLng=d.get("lng"))
    if "user" in g and b["user_id"] == g.user["id"] and b["status"] in LIVE:
        out["pass"] = pass_sig(b["id"])  # only the driver gets the signed pass
    if history:
        out["history"] = [dict(at=h["at"], text=h["text"]) for h in q("SELECT at, text FROM booking_events WHERE booking_id=? ORDER BY id", b["id"])]
    return out


def get_booking(bid, as_staff=False):
    b = q1("SELECT * FROM bookings WHERE id=?", bid)
    u = g.user
    if not b:
        raise ApiError("Booking not found.", 404)
    owner = q1("SELECT owner_id FROM lots WHERE id=?", b["lot_id"])["owner_id"]
    is_staff = runs_lot(owner)
    if b["user_id"] != u["id"] and not is_staff:
        raise ApiError("Booking not found.", 404)
    if as_staff and not is_staff:
        raise ApiError("Only the parking owner can do this.", 403)
    return b


def overlap(lot_id, stall, start, end, exclude=""):
    return q1(f"SELECT id, start, end, status FROM bookings WHERE lot_id=? AND stall=? AND start<? AND {HELD} AND id<>? ORDER BY start LIMIT 1",
              lot_id, stall, end, *held_args(start), exclude)


def next_booking_id(start):
    year = time.localtime(start / 1000).tm_year
    row = q1("SELECT MAX(CAST(substr(id, 9) AS INTEGER)) FROM bookings WHERE id LIKE ?", f"PK-{year}-%")
    return f"PK-{year}-{(row[0] or 0) + 1:03d}"


def hm(ms):
    return time.strftime("%H:%M", time.localtime(ms / 1000))


@app.get("/api/bookings")
@auth()
def bookings():
    u, scope = g.user, request.args.get("scope", "mine")
    base = "SELECT b.*, u.name AS user_name FROM bookings b JOIN users u ON u.id=b.user_id "
    if scope == "lots" and u["role"] in ("owner", "admin", "staff"):  # bookings at the lots I run
        rows = q(base + "JOIN lots l ON l.id=b.lot_id WHERE (l.owner_id=? OR ?='admin') AND b.start>? ORDER BY b.start DESC LIMIT 300",
                 boss(u), u["role"], now_ms() - 7 * DAY)
    elif scope == "now":
        rows = q(base + "WHERE b.user_id=? AND b.status IN ('confirmed','active') ORDER BY b.start", u["id"])
    else:
        rows = q(base + "WHERE b.user_id=? ORDER BY b.start DESC LIMIT 200", u["id"])
    return jsonify(bookings=[booking_json(b) for b in rows])


@app.get("/api/bookings/<bid>")
@auth()
def booking_detail(bid):
    get_booking(bid)  # permission check
    return jsonify(booking=booking_json(q1("SELECT b.*, u.name AS user_name FROM bookings b JOIN users u ON u.id=b.user_id WHERE b.id=?", bid), history=True))


@app.post("/api/bookings")
@auth("driver")
def create_booking():
    d = body()
    lot_id, stall = text(d, "lotId", 40), text(d, "stall", 10)
    start, hours = int(num(d, "start", 0, 4e12)), int(num(d, "hours", 1, 24))
    t = now_ms()
    if start < t - 5 * MIN:
        raise ApiError("Arrival time is in the past. Pick a current or future time.")
    if start > t + 30 * DAY:
        raise ApiError("You can book up to 30 days ahead.")
    end = start + hours * HOUR
    with Tx():
        lot = get_lot(lot_id)
        if lot["approval"] != "approved" or not lot["active"]:
            raise ApiError("This parking is not open for bookings.")
        st = q1("SELECT state FROM stalls WHERE lot_id=? AND num=?", lot_id, stall)
        if not st:
            raise ApiError(f"Bay {stall} does not exist here.", 404)
        if st["state"] == "occupied" and start < t + HOUR:
            raise ApiError(f"Bay {stall} is occupied right now. Pick another bay.", 409)
        c = overlap(lot_id, stall, start, end)
        if c:
            raise ApiError(f"Bay {stall} still has a car in it. Pick another bay." if c["status"] == "active" and c["end"] < start + HOUR
                           else f"Bay {stall} is already booked from {hm(c['start'])} to {hm(c['end'])}. Pick another bay or time.", 409)
        f, parts = price_factor(lot["smart_pricing"], start)
        rate = round(lot["price"] * f)
        total = rate * hours
        bid, paid, ref = next_booking_id(start), min(BILL["advance"], total), "TXN-SIM-" + secrets.token_hex(3).upper()
        method = pay_method(d)
        db().execute("INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,0,0,?,'paid-sim','confirmed',NULL,NULL,?,?,?)",
                     (bid, g.user["id"], lot_id, stall, start, end, rate, total, paid, method, text(d, "vehicle", 20, False).upper() or g.user["vehicle"], ref, t))
        name = json.loads(lot["data"])["name"]
        log(bid, f"Booked bay {stall} at {name}. Advance {rs(paid)} paid with {METHODS[method]} (simulated) · {ref}")
        if parts:
            log(bid, f"Smart price {rs(rate)}/hour ({', '.join(parts)})")
        notify(g.user["id"], f"Booking {bid} confirmed: bay {stall} at {name}, {hm(start)}.")
        notify(lot["owner_id"], f"New booking {bid}: bay {stall}, {hm(start)}, {hours} h.")
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True)), 201


@app.post("/api/bookings/<bid>/cancel")
@auth()
def cancel_booking(bid):
    with Tx():
        b = get_booking(bid)
        qt = cancel_quote(b)
        if not qt["allowed"]:
            raise ApiError(qt["reason"])
        by_parking = b["user_id"] != g.user["id"]
        if by_parking:  # the parking cancelled, not the driver: never charge the driver for it
            qt.update(fee=0, refund=b["paid"])
        reason = text(request.get_json(silent=True) or {}, "reason", 200, False)
        db().execute("UPDATE bookings SET status='cancelled', cancel_fee=?, refunded=?, paid=?, payment_status='refunded-sim' WHERE id=?", (qt["fee"], qt["refund"], qt["fee"], bid))
        log(bid, f"Cancelled{' by the parking' if by_parking else ''}{': ' + reason if reason else ''}. Fee {rs(qt['fee'])}, refund {rs(qt['refund'])} (simulated).")
        if by_parking:
            notify(b["user_id"], f"Booking {bid} was cancelled by the parking{': ' + reason if reason else ''}. Full refund {rs(qt['refund'])} (simulated).")
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True))


@app.post("/api/bookings/<bid>/extend")
@auth("driver")
def extend_booking(bid):
    hrs = int(num(body(), "hours", 1, 12))
    with Tx():
        b = get_booking(bid)
        if b["user_id"] != g.user["id"] or b["status"] not in LIVE:
            raise ApiError("Only your upcoming or active bookings can be extended.")
        new_end = b["end"] + hrs * HOUR
        c = overlap(b["lot_id"], b["stall"], b["end"], new_end, bid)
        if c:
            raise ApiError(f"Bay {b['stall']} is booked by someone else from {hm(c['start'])}. You can't extend past that.", 409)
        db().execute("UPDATE bookings SET end=?, total=total+? WHERE id=?", (new_end, b["rate"] * hrs, bid))
        log(bid, f"Extended by {hrs} h until {hm(new_end)} (+{rs(b['rate'] * hrs)}, paid at exit).")
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True))


@app.post("/api/bookings/<bid>/checkin")
@auth("owner", "admin", "staff")
def checkin(bid):
    """The owner scans the driver's QR pass (booking id + signature), or types the id AND the car's plate."""
    d = request.get_json(silent=True) or {}
    with Tx():
        b = get_booking(bid, as_staff=True)
        t = now_ms()
        sig_ok = hmac.compare_digest(str(d.get("sig", "")), pass_sig(bid))
        plate_ok = bool(plate(b["vehicle"])) and plate(d.get("plate")) == plate(b["vehicle"])
        if not (sig_ok or plate_ok):
            raise ApiError("Scan the driver's QR pass, or type the car's number plate to check in." if not d.get("plate")
                           else f"That plate doesn't match this booking. Do not let the car in.", 403)
        if b["status"] == "cancelled":
            raise ApiError("This booking was cancelled. Do not let the car in.", 409)
        if b["status"] == "completed":
            raise ApiError("This booking has already ended.", 409)
        if b["checked_in"]:
            raise ApiError(f"Already checked in at {hm(b['checked_in'])}. This pass cannot be used twice.", 409)
        if t < b["start"] - 30 * MIN:
            raise ApiError(f"Too early. This booking starts at {hm(b['start'])} (check-in opens 30 minutes before).", 409)
        db().execute("UPDATE bookings SET checked_in=?, status='active' WHERE id=?", (t, bid))
        log(bid, f"Checked in at bay {b['stall']} ({'QR pass' if sig_ok else 'plate checked'}).")
        notify(b["user_id"], f"Your car is checked in at bay {b['stall']}. The bill counts from now.")
        open_gate(b["lot_id"])
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True))


@app.post("/api/bookings/<bid>/checkout")
@auth()
def checkout(bid):
    with Tx():
        b = get_booking(bid)
        if b["status"] != "active":
            raise ApiError("Only a checked-in booking can be checked out.")
        bl = do_checkout(b)
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True), receipt=bl)


def do_checkout(b, how=""):
    bl = bill(b)
    db().execute("UPDATE bookings SET status='completed', checked_out=?, total=?, paid=?, refunded=?, payment_status='paid-sim' WHERE id=?",
                 (now_ms(), bl["total"], bl["total"], bl["refund"], b["id"]))
    db().execute("UPDATE stalls SET state='available' WHERE lot_id=? AND num=? AND lot_id<>?", (b["lot_id"], b["stall"], LIVE_LOT))
    log(b["id"], f"Checked out{how}. Bill {rs(bl['total'])}, paid at exit {rs(bl['due'])}{' in cash' if b['method'] == 'walk-in' else ''}, refunded {rs(bl['refund'])} (simulated).")
    if b["method"] != "walk-in":
        notify(b["user_id"], f"Checked out of bay {b['stall']}{how}. Bill {rs(bl['total'])}. Thanks for using ParkEase!")
    open_gate(b["lot_id"])
    return bl


def open_gate(lot_id):
    """Tell the live lot's barrier to open (the ESP32 reads this in its next update reply)."""
    if lot_id == LIVE_LOT:
        db().execute("INSERT OR REPLACE INTO meta VALUES('gate_until', ?)", (str(now_ms() + 20_000),))


def sweep():
    """No-shows: 30 min after arrival with no check-in, the booking is cancelled and the bay is freed.
    Runs on each logged-in request because the free host has no background jobs."""
    snapshot()
    over = q("SELECT b.* FROM bookings b WHERE status='active' AND method NOT IN ('walk-in','pass') AND end<? AND NOT EXISTS (SELECT 1 FROM booking_events e WHERE e.booking_id=b.id AND e.text LIKE 'Overstay%')", now_ms())
    if over:
        with Tx():
            for b in over:
                log(b["id"], "Overstay: booked time ended, the bill keeps running until check-out.")
                notify(b["user_id"], f"Your booked time at bay {b['stall']} has ended. The bill keeps running: extend or check out.")
    cutoff = now_ms() - BILL["no_show_min"] * MIN
    late = q("SELECT * FROM bookings WHERE status='confirmed' AND checked_in IS NULL AND start<?", cutoff)
    if not late:
        return
    with Tx():
        for b in late:
            fee = min(BILL["no_show_fee"], b["paid"])
            if db().execute("UPDATE bookings SET status='cancelled', cancel_fee=?, refunded=?, paid=?, payment_status='refunded-sim' WHERE id=? AND status='confirmed'",
                            (fee, b["paid"] - fee, fee, b["id"])).rowcount:
                log(b["id"], f"No-show: fee {rs(fee)}, refund {rs(b['paid'] - fee)}, bay released.")
                notify(b["user_id"], f"Booking {b['id']} was cancelled as a no-show. Fee {rs(fee)}, refund {rs(b['paid'] - fee)} (simulated).")


# ---------------------------------------------------------------- gate staff (owner's guards)
@app.get("/api/staff")
@auth("owner")
def staff_list():
    return jsonify(staff=[user_json(u) for u in q("SELECT * FROM users WHERE employer_id=? ORDER BY created", g.user["id"])])


@app.post("/api/staff")
@auth("owner")
def staff_add():
    """A guard account that can only scan passes, check cars in/out and log walk-ins at this owner's lots."""
    d = body()
    name, email, pw = text(d, "name", 80), text(d, "email", 120).lower(), str(d.get("password") or "")
    if "@" not in email:
        raise ApiError("Enter a valid email address.")
    if len(pw) < 6:
        raise ApiError("Password must be at least 6 characters.")
    if q1("SELECT 1 FROM users WHERE email=?", email):
        raise ApiError("An account with this email already exists.", 409)
    uid = new_id("u")
    with Tx():
        db().execute("INSERT INTO users(id,name,email,phone,role,status,pass_hash,created,employer_id) VALUES(?,?,?,?,'staff','active',?,?,?)",
                     (uid, name, email, text(d, "phone", 30, False), generate_password_hash(pw), now_ms(), g.user["id"]))
    return jsonify(user=user_json(q1("SELECT * FROM users WHERE id=?", uid))), 201


@app.patch("/api/staff/<uid>")
@auth("owner")
def staff_update(uid):
    status = body().get("status")
    if status not in ("active", "suspended"):
        raise ApiError("status must be active or suspended.")
    with Tx():
        if not db().execute("UPDATE users SET status=? WHERE id=? AND employer_id=?", (status, uid, g.user["id"])).rowcount:
            raise ApiError("Staff member not found.", 404)
        if status == "suspended":
            db().execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    return jsonify(ok=True)


# ---------------------------------------------------------------- walk-ins (cars without a booking)
@app.post("/api/walkins")
@auth("owner", "staff", "admin")
def walkin():
    """Guard parks a car that came without booking: the bill runs from now and is paid in cash at exit."""
    d = body()
    lot_id, stall, car = text(d, "lotId", 40), text(d, "stall", 10), plate(d.get("plate"))
    if len(car) < 3:
        raise ApiError("Type the car's number plate.")
    t = now_ms()
    with Tx():
        lot = get_lot(lot_id)
        if not runs_lot(lot["owner_id"]):
            raise ApiError("You can only add walk-ins at your own parking.", 403)
        st = q1("SELECT state FROM stalls WHERE lot_id=? AND num=?", lot_id, stall)
        if not st:
            raise ApiError(f"Bay {stall} does not exist here.", 404)
        if (st["state"] == "occupied" and lot_id != LIVE_LOT) or overlap(lot_id, stall, t, t + HOUR):
            raise ApiError(f"Bay {stall} is taken or booked in the next hour. Pick another bay.", 409)
        f, _ = price_factor(lot["smart_pricing"], t)
        rate, bid = round(lot["price"] * f), next_booking_id(t)
        db().execute("INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,0,0,0,'walk-in','cash-at-exit','active',?,NULL,?,'',?)",
                     (bid, g.user["id"], lot_id, stall, t, t + HOUR, rate, rate, t, car, t))
        log(bid, f"Walk-in {car} parked in bay {stall} by {g.user['name']}. Pays cash at exit.")
        open_gate(lot_id)
    return jsonify(booking=booking_json(q1("SELECT * FROM bookings WHERE id=?", bid), history=True)), 201


# ---------------------------------------------------------------- monthly passes
def pass_json(p, lot_name=None, user_name=None):
    t = now_ms()
    out = dict(id=p["id"], lotId=p["lot_id"], lotName=lot_name, plate=p["plate"], start=p["start"], end=p["end"], price=p["price"], method=p["method"],
               uses=p["uses"], lastUsed=p["last_used"], valid=p["start"] <= t < p["end"], daysLeft=max(0, math.ceil((p["end"] - t) / DAY)))
    if user_name:
        out["userName"] = user_name
    if "user" in g and p["user_id"] == g.user["id"]:
        out["pass"] = pass_sig(p["id"])
    return out


def monthly_price(lot):
    return json.loads(lot["data"]).get("monthlyPrice") or lot["price"] * 30


@app.get("/api/passes")
@auth()
def passes():
    u = g.user
    sql = "SELECT p.*, json_extract(l.data,'$.name') AS lot_name, u.name AS user_name FROM passes p JOIN lots l ON l.id=p.lot_id JOIN users u ON u.id=p.user_id "
    if u["role"] == "driver":
        rows = q(sql + "WHERE p.user_id=? ORDER BY p.end DESC", u["id"])
    else:
        rows = q(sql + "WHERE l.owner_id=? OR ?='admin' ORDER BY p.end DESC LIMIT 200", boss(u), u["role"])
    return jsonify(passes=[pass_json(r, r["lot_name"], r["user_name"]) for r in rows])


@app.post("/api/passes")
@auth("driver")
def buy_pass():
    d = body()
    lot = get_lot(text(d, "lotId", 40))
    car = plate(d.get("plate") or g.user["vehicle"])
    if len(car) < 3:
        raise ApiError("Add your car's number plate for the pass.")
    t = now_ms()
    if q1("SELECT 1 FROM passes WHERE user_id=? AND lot_id=? AND end>? AND plate=?", g.user["id"], lot["id"], t, car):
        raise ApiError("You already have a valid monthly pass here for this car.", 409)
    pid, price, method = "MP-" + secrets.token_hex(3).upper(), monthly_price(lot), pay_method(d)
    with Tx():
        db().execute("INSERT INTO passes VALUES(?,?,?,?,?,?,?,?,0,NULL,?)", (pid, g.user["id"], lot["id"], car, t, t + 30 * DAY, price, method, t))
        name = json.loads(lot["data"])["name"]
        notify(g.user["id"], f"Monthly pass for {name} is active for 30 days. Paid {rs(price)} with {METHODS[method]} (simulated).")
        notify(lot["owner_id"], f"New monthly pass at {name}: {car}, {rs(price)}.")
    return jsonify(**{"pass": pass_json(q1("SELECT * FROM passes WHERE id=?", pid), name)}), 201


@app.post("/api/passes/<pid>/scan")
@auth("owner", "staff", "admin")
def scan_pass(pid):
    """Guard scans a monthly pass. Without 'stall' it only checks the pass. With 'stall' the car goes in:
    the bay is held (Rs 0 booking) until check-out, the visit is counted and the live lot's barrier opens."""
    d = request.get_json(silent=True) or {}
    p = q1("SELECT p.*, json_extract(l.data,'$.name') AS lot_name, l.owner_id, u.name AS user_name FROM passes p JOIN lots l ON l.id=p.lot_id "
           "JOIN users u ON u.id=p.user_id WHERE p.id=?", pid)
    if not p or not runs_lot(p["owner_id"]):
        raise ApiError(f"No monthly pass {pid} at your parking.", 404)
    if not hmac.compare_digest(str(d.get("sig", "")), pass_sig(pid)):
        raise ApiError("This pass is not genuine. Do not let the car in.", 403)
    t, stall, booking = now_ms(), str(d.get("stall") or "").strip(), None
    if stall:
        if not p["start"] <= t < p["end"]:
            raise ApiError("This pass has expired. Do not let the car in.", 409)
        with Tx():
            if q1("SELECT 1 FROM bookings WHERE method='pass' AND status='active' AND vehicle=? AND lot_id=?", p["plate"], p["lot_id"]):
                raise ApiError(f"{p['plate']} is already inside on this pass.", 409)
            st = q1("SELECT state FROM stalls WHERE lot_id=? AND num=?", p["lot_id"], stall)
            if not st:
                raise ApiError(f"Bay {stall} does not exist here.", 404)
            if (st["state"] == "occupied" and p["lot_id"] != LIVE_LOT) or overlap(p["lot_id"], stall, t, t + HOUR):
                raise ApiError(f"Bay {stall} is taken or booked in the next hour. Pick another bay.", 409)
            bid = next_booking_id(t)
            db().execute("INSERT INTO bookings VALUES(?,?,?,?,?,?,0,0,0,0,0,'pass','paid-sim','active',?,NULL,?,?,?)",
                         (bid, p["user_id"], p["lot_id"], stall, t, t + HOUR, t, p["plate"], pid, t))
            log(bid, f"Monthly pass {pid}: {p['plate']} parked in bay {stall}.")
            db().execute("UPDATE passes SET uses=uses+1, last_used=? WHERE id=?", (t, pid))
            notify(p["user_id"], f"Welcome! Monthly pass: bay {stall} at {p['lot_name']}. Check out when you leave.")
            open_gate(p["lot_id"])
        booking = booking_json(q1("SELECT * FROM bookings WHERE id=?", bid))
    return jsonify(**{"pass": pass_json(q1("SELECT * FROM passes WHERE id=?", pid), p["lot_name"], p["user_name"]), "booking": booking})


# ---------------------------------------------------------------- busy hours for owners
@app.get("/api/lots/<lot_id>/occupancy")
@auth("owner", "staff", "admin")
def occupancy(lot_id):
    """Average share of bays in use for each weekday x hour over the last 4 weeks (from bookings)."""
    lot = get_lot(lot_id)
    if not runs_lot(lot["owner_id"]):
        raise ApiError("Only the parking owner can see this.", 403)
    bays = q1("SELECT COUNT(*) FROM stalls WHERE lot_id=?", lot_id)[0] or 1
    t, weeks = now_ms(), 4
    since = t - weeks * 7 * DAY
    grid = [[0.0] * 24 for _ in range(7)]
    for b in q("SELECT start, COALESCE(checked_out, CASE WHEN status='active' THEN ? ELSE end END) AS e FROM bookings "
               "WHERE lot_id=? AND status<>'cancelled' AND start<? AND end>?", t, lot_id, t, since):
        h = max(b["start"], since) // HOUR * HOUR
        while h < min(b["e"], t):
            lt = time.localtime(h / 1000)
            grid[lt.tm_wday][lt.tm_hour] += 1
            h += HOUR
    grid = [[round(min(1.0, c / (weeks * bays)), 2) for c in row] for row in grid]
    best = max(((d, h) for d in range(7) for h in range(24)), key=lambda x: grid[x[0]][x[1]])
    return jsonify(grid=grid, bays=bays, busiest=dict(day=best[0], hour=best[1], share=grid[best[0]][best[1]]))


# ---------------------------------------------------------------- reports (in-app view + CSV export)
REPORT_ROWS = 500  # rows sent for the screen and the PDF table; the CSV always has every row
CSV_COLS = ["Booking", "Date", "Arrived", "Left", "Parking", "City", "Bay", "Car", "Driver", "Method", "Status", "Rate", "Total", "Paid", "Refunded", "Fee"]


def report_scope():
    """WHERE clause + args for the bookings this user may see, after the filters in the address."""
    u, a = g.user, request.args
    try:
        t = now_ms()
        start = int(a.get("from") or t - 30 * DAY)
        end = int(a.get("to") or t)
    except ValueError:
        raise ApiError("'from' and 'to' must be numbers.")
    if u["role"] == "staff":  # gate staff get today's shift log only
        lt = time.localtime(t / 1000)
        start, end = t - (lt.tm_hour * 3600 + lt.tm_min * 60 + lt.tm_sec) * 1000, t
    where, args = ["b.start>=?", "b.start<?"], [start, end]
    if u["role"] == "driver":
        where.append("b.user_id=?"); args.append(u["id"])
    elif u["role"] in ("owner", "staff"):
        where.append("l.owner_id=?"); args.append(boss(u))
    if a.get("lot"):
        where.append("b.lot_id=?"); args.append(a["lot"])
    if a.get("owner") and u["role"] == "admin":
        where.append("l.owner_id=?"); args.append(a["owner"])
    if a.get("city") and u["role"] == "admin":
        where.append("json_extract(l.data,'$.city')=?"); args.append(a["city"])
    if a.get("status"):
        if a["status"] not in ("confirmed", "active", "completed", "cancelled"):
            raise ApiError("Unknown status.")
        where.append("b.status=?"); args.append(a["status"])
    if a.get("method"):
        if a["method"] not in METHODS:
            raise ApiError("Unknown payment method.")
        where.append("b.method=?"); args.append(a["method"])
    return " AND ".join(where), args, start, end


REPORT_FROM = "FROM bookings b JOIN lots l ON l.id=b.lot_id JOIN users u ON u.id=b.user_id WHERE "


def report_row(r):
    return dict(id=r["id"], start=r["start"], checkedIn=r["checked_in"], checkedOut=r["checked_out"], lotId=r["lot_id"], lotName=r["lot_name"], city=r["city"],
                stall=r["stall"], vehicle=r["vehicle"], userName="Walk-in" if r["method"] == "walk-in" else r["user_name"], method=r["method"], status=r["status"],
                rate=r["rate"], total=r["total"], paid=r["paid"], refunded=r["refunded"], cancelFee=r["cancel_fee"])


@app.get("/api/reports")
@auth()
def reports():
    """Totals, earnings per day and per lot, and the newest rows for the chosen range. ?format=csv returns every row as a CSV file."""
    where, args, start, end = report_scope()
    cols = "b.*, json_extract(l.data,'$.name') AS lot_name, json_extract(l.data,'$.city') AS city, u.name AS user_name "
    if request.args.get("format") == "csv":
        import csv, io
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(CSV_COLS)
        stamp = lambda ms: time.strftime("%Y-%m-%d %H:%M", time.localtime(ms / 1000)) if ms else ""
        for r in db().execute("SELECT " + cols + REPORT_FROM + where + " ORDER BY b.start DESC", args):
            x = report_row(r)
            w.writerow([x["id"], stamp(x["start"]), stamp(x["checkedIn"]), stamp(x["checkedOut"]), x["lotName"], x["city"] or "", x["stall"], x["vehicle"],
                        x["userName"], METHODS.get(x["method"], x["method"]), x["status"], x["rate"], x["total"], x["paid"], x["refunded"], x["cancelFee"]])
        name = f"parkease-report-{time.strftime('%Y%m%d', time.localtime(start / 1000))}-{time.strftime('%Y%m%d', time.localtime(end / 1000))}.csv"
        return app.response_class("\ufeff" + out.getvalue(), mimetype="text/csv",  # BOM: Excel then shows Urdu names and the Rs sign correctly
                                  headers={"Content-Disposition": f'attachment; filename="{name}"'})
    s = q1("SELECT COUNT(*), SUM(b.status='completed'), SUM(b.status='cancelled'), SUM(b.status='active'), SUM(b.status='confirmed'), COALESCE(SUM(b.paid),0), "
           "COALESCE(SUM(b.refunded),0), SUM(b.method='walk-in'), SUM(b.method='pass') " + REPORT_FROM + where, *args)
    days = q("SELECT date(b.start/1000,'unixepoch','localtime') AS d, COUNT(*), COALESCE(SUM(b.paid),0) " + REPORT_FROM + where + " GROUP BY d ORDER BY d", *args)
    lots_ = q("SELECT b.lot_id, json_extract(l.data,'$.name'), json_extract(l.data,'$.city'), COUNT(*), COALESCE(SUM(b.paid),0) " + REPORT_FROM + where +
              " GROUP BY b.lot_id ORDER BY 5 DESC", *args)
    rows = q("SELECT " + cols + REPORT_FROM + where + f" ORDER BY b.start DESC LIMIT {REPORT_ROWS}", *args)
    u = g.user
    # monthly passes sold in the range (staff see none: they don't handle money)
    pw, pa = "p.created>=? AND p.created<?", [start, end]
    if u["role"] == "driver":
        pw += " AND p.user_id=?"; pa.append(u["id"])
    elif u["role"] == "owner":
        pw += " AND l.owner_id=?"; pa.append(u["id"])
    if request.args.get("lot"):
        pw += " AND p.lot_id=?"; pa.append(request.args["lot"])
    if u["role"] == "admin" and request.args.get("owner"):
        pw += " AND l.owner_id=?"; pa.append(request.args["owner"])
    if u["role"] == "admin" and request.args.get("city"):
        pw += " AND json_extract(l.data,'$.city')=?"; pa.append(request.args["city"])
    # passes have no booking status or payment method, so those filters leave them out
    ps = (0, 0) if u["role"] == "staff" or request.args.get("status") or request.args.get("method") else q1(f"SELECT COUNT(*), COALESCE(SUM(p.price),0) FROM passes p JOIN lots l ON l.id=p.lot_id WHERE {pw}", *pa)
    if u["role"] == "admin":
        options = dict(owners=[dict(id=r[0], name=r[1], business=r[2]) for r in q("SELECT id, name, business FROM users WHERE role='owner' ORDER BY name")],
                       cities=[r[0] for r in q("SELECT DISTINCT json_extract(data,'$.city') FROM lots WHERE json_extract(data,'$.city') IS NOT NULL ORDER BY 1")])
    elif u["role"] == "owner":
        options = dict(lots=[dict(id=r[0], name=json.loads(r[1])["name"]) for r in q("SELECT id, data FROM lots WHERE owner_id=? ORDER BY created", u["id"])])
    else:
        options = {}
    return jsonify(start=start, end=end, rowCount=s[0], rowLimit=REPORT_ROWS, options=options,
                   summary=dict(bookings=s[0], completed=s[1] or 0, cancelled=s[2] or 0, active=s[3] or 0, upcoming=s[4] or 0, earnings=s[5], refunds=s[6],
                                walkIns=s[7] or 0, passEntries=s[8] or 0, passesSold=ps[0], passSales=ps[1]),
                   perDay=[dict(day=r[0], bookings=r[1], earnings=r[2]) for r in days],
                   perLot=[dict(id=r[0], name=r[1], city=r[2], bookings=r[3], earnings=r[4]) for r in lots_],
                   rows=[report_row(r) for r in rows])


# ---------------------------------------------------------------- issues, notifications, admin
@app.get("/api/issues")
@auth()
def issues():
    u = g.user
    sql = "SELECT i.*, u.name AS user_name FROM issues i JOIN users u ON u.id=i.user_id "
    rows = q(sql + "ORDER BY i.created DESC LIMIT 200") if u["role"] == "admin" else q(sql + "WHERE i.user_id=? ORDER BY i.created DESC", u["id"])
    return jsonify(issues=[dict(id=r["id"], userName=r["user_name"], lotId=r["lot_id"], bookingId=r["booking_id"], category=r["category"], message=r["message"],
                                status=r["status"], adminNote=r["admin_note"], created=r["created"]) for r in rows])


@app.post("/api/issues")
@auth()
def create_issue():
    d = body()
    iid = new_id("iss")
    with Tx():
        db().execute("INSERT INTO issues VALUES(?,?,?,?,?,?,'open','',?)", (iid, g.user["id"], text(d, "lotId", 40, False) or None, text(d, "bookingId", 20, False) or None,
                     text(d, "category", 40), text(d, "message", 1000), now_ms()))
        for a in q("SELECT id FROM users WHERE role='admin'"):
            notify(a["id"], f"New issue reported by {g.user['name']}.")
    return jsonify(id=iid), 201


@app.patch("/api/issues/<iid>")
@auth("admin")
def update_issue(iid):
    d = body()
    status = d.get("status")
    if status not in ("open", "in-progress", "resolved"):
        raise ApiError("status must be open, in-progress or resolved.")
    with Tx():
        r = q1("SELECT user_id FROM issues WHERE id=?", iid)
        if not r:
            raise ApiError("Issue not found.", 404)
        db().execute("UPDATE issues SET status=?, admin_note=? WHERE id=?", (status, text(d, "adminNote", 500, False), iid))
        notify(r["user_id"], f"Your issue is now {status}.")
    return jsonify(ok=True)


@app.get("/api/notifications")
@auth()
def notifications():
    rows = q("SELECT id, text, at, read FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50", g.user["id"])
    return jsonify(notifications=[dict(r) for r in rows])


@app.post("/api/notifications/read")
@auth()
def read_notifications():
    with Tx():
        db().execute("UPDATE notifications SET read=1 WHERE user_id=?", (g.user["id"],))
    return jsonify(ok=True)


@app.get("/api/admin/users")
@auth("admin")
def admin_users():
    return jsonify(users=[user_json(u) for u in q("SELECT * FROM users ORDER BY created")])


@app.patch("/api/admin/users/<uid>")
@auth("admin")
def admin_user(uid):
    d = body()
    if uid == g.user["id"]:
        raise ApiError("You can't change your own admin account here.")
    status, role = d.get("status"), d.get("role")
    if status not in (None, "active", "suspended") or role not in (None, "driver", "owner", "admin"):
        raise ApiError("status must be active/suspended; role must be driver/owner/admin.")
    with Tx():
        if status:
            db().execute("UPDATE users SET status=? WHERE id=?", (status, uid))
            if status == "suspended":
                db().execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        if role:
            db().execute("UPDATE users SET role=? WHERE id=?", (role, uid))
    return jsonify(ok=True)


@app.get("/api/admin/stats")
@auth("admin", "owner")
def stats():
    u = g.user
    own = "" if u["role"] == "admin" else " AND l.owner_id=?"
    args = () if u["role"] == "admin" else (u["id"],)
    base = "FROM bookings b JOIN lots l ON l.id=b.lot_id WHERE 1=1" + own
    since = now_ms() - 30 * DAY
    return jsonify(
        bookings=q1(f"SELECT COUNT(*) {base}", *args)[0],
        cancelled=q1(f"SELECT COUNT(*) {base} AND b.status='cancelled'", *args)[0],
        active=q1(f"SELECT COUNT(*) {base} AND b.status='active'", *args)[0],
        revenue30=q1(f"SELECT COALESCE(SUM(b.paid),0) {base} AND b.created>?", *args, since)[0],
        perLot=[dict(id=r[0], name=json.loads(r[1])["name"], revenue=r[2], bookings=r[3]) for r in
                q(f"SELECT l.id, l.data, COALESCE(SUM(CASE WHEN b.status<>'cancelled' THEN b.total END),0), COUNT(b.id) FROM lots l LEFT JOIN bookings b ON b.lot_id=l.id WHERE 1=1{own} GROUP BY l.id", *args)],
        users=q1("SELECT COUNT(*) FROM users")[0] if u["role"] == "admin" else None,
        pendingLots=q1("SELECT COUNT(*) FROM lots WHERE approval='pending'")[0] if u["role"] == "admin" else None,
        openIssues=q1("SELECT COUNT(*) FROM issues WHERE status<>'resolved'")[0] if u["role"] == "admin" else None)


@app.post("/api/admin/reset")
@auth("admin")
def reset():
    if not ADMIN_RESET:
        raise ApiError("Reset is turned off on this server.", 403)
    if not RESET_PIN:
        raise ApiError("Reset needs a PIN. Set PARKEASE_RESET_PIN in the server's WSGI file.", 403)
    if not hmac.compare_digest(str((request.get_json(silent=True) or {}).get("pin", "")), RESET_PIN):
        raise ApiError("Wrong reset PIN.", 403)
    snapshot(force=True)  # keep a copy of everything before wiping it
    close_db(None)
    init_db(reset=True)
    return jsonify(ok=True, message="Demo data restored. Everyone has to log in again.")


# ---------------------------------------------------------------- polling + live ESP32 lot
@app.get("/api/rev")
def rev():
    """Cheap check the phones call every few seconds: reload only when this number changes."""
    r = q1("SELECT v FROM meta WHERE k='rev'")
    return jsonify(rev=int(r[0]) if r else 0, now=now_ms(), demo=ADMIN_RESET)


@app.post("/api/update")
def sensor_update():
    """The ESP32 posts {"device_key": "...", "slots": [0,1,0,0]} on every change and every couple of seconds.
    A bay that fills checks in the booking for it; a bay that empties checks it out.
    The reply says whether to open the barrier: {"ok": true, "open_gate": false}."""
    d = request.get_json(silent=True, force=True) or {}  # force: the ESP32's reused connection may not repeat the JSON header
    if not secrets.compare_digest(str(d.get("device_key", "")), DEVICE_KEY):
        return jsonify(error="wrong or missing device_key"), 401
    nums = [r[0] for r in q("SELECT num FROM stalls WHERE lot_id=? ORDER BY num", LIVE_LOT)]
    slots = d.get("slots")
    if not isinstance(slots, list) or len(slots) != len(nums) or any(v not in (0, 1) for v in slots):
        return jsonify(error=f"'slots' must be a list of {len(nums)} values, each 0 or 1"), 400
    t, changed = now_ms(), 0
    current = {r["num"]: r["state"] for r in q("SELECT num, state FROM stalls WHERE lot_id=?", LIVE_LOT)}
    owner = q1("SELECT owner_id FROM lots WHERE id=?", LIVE_LOT)["owner_id"]
    db().execute("BEGIN IMMEDIATE")
    try:
        for n, v in zip(nums, slots):
            state = "occupied" if v else "available"
            if current.get(n) == state:
                continue
            changed += 1
            db().execute("UPDATE stalls SET state=?, updated=? WHERE lot_id=? AND num=?", (state, t, LIVE_LOT, n))
            db().execute("INSERT INTO sensor_events(stall,occupied,at) VALUES(?,?,?)", (n, v, t))
            if v:
                sensor_arrived(n, t, owner)
            else:
                b = q1("SELECT * FROM bookings WHERE lot_id=? AND stall=? AND status='active'", LIVE_LOT, n)
                if b:
                    do_checkout(b, " automatically (the bay sensor saw the car leave)")
        if changed:
            bump()
        until = q1("SELECT v FROM meta WHERE k='gate_until'")
        open_now = bool(until and int(until[0]) > t)
        if open_now:  # open once per check-in / check-out
            db().execute("DELETE FROM meta WHERE k='gate_until'")
        db().execute("COMMIT")
    except Exception:
        db().execute("ROLLBACK")
        raise
    return jsonify(ok=True, changed=changed, open_gate=open_now)


def sensor_arrived(n, t, owner):
    """A car just filled bay n of the live lot."""
    if q1("SELECT 1 FROM bookings WHERE lot_id=? AND stall=? AND status='active'", LIVE_LOT, n):
        return  # already checked in at the gate
    b = q1("SELECT * FROM bookings WHERE lot_id=? AND stall=? AND status='confirmed' AND start-?<=? AND end>? ORDER BY start LIMIT 1",
           LIVE_LOT, n, 30 * MIN, t, t)
    if b:
        db().execute("UPDATE bookings SET checked_in=?, status='active' WHERE id=?", (t, b["id"]))
        log(b["id"], f"Checked in automatically: the bay sensor saw the car in {n}.")
        notify(b["user_id"], f"Welcome! The sensor saw your car in bay {n}. The bill counts from now.")
        return
    other = q1("SELECT u.name FROM bookings b JOIN users u ON u.id=b.user_id WHERE b.lot_id=? AND b.stall=? AND b.status='confirmed' AND b.start<? AND b.end>?",
               LIVE_LOT, n, t + HOUR, t)
    notify(owner, f"Bay {n} at SMH Smart Parking: a car parked there " +
           (f"but the bay is booked for {other['name']}. Wrong bay?" if other else "without a booking."))


@app.get("/api/slots")
def sensor_slots():
    """Kept for the old hardware dashboard: live bay states, no login needed (read-only)."""
    rows = q("SELECT num, state, updated FROM stalls WHERE lot_id=? ORDER BY num", LIVE_LOT)
    return jsonify(slots=[dict(id=i + 1, num=r["num"], occupied=r["state"] == "occupied", updated_at=r["updated"]) for i, r in enumerate(rows)],
                   free=sum(r["state"] != "occupied" for r in rows), total=len(rows))


@app.get("/api/events")
def sensor_events():
    limit = max(1, min(200, int(request.args.get("limit", 30))))
    return jsonify(events=[dict(r) for r in q("SELECT stall, occupied, at FROM sensor_events ORDER BY id DESC LIMIT ?", limit)])


@app.get("/")
def home():
    return jsonify(app="SMH ParkEase server", ok=True, docs="See README.md for the API list.")


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=False)
