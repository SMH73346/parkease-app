"""Run:  python -m pytest -q   (uses a throwaway database, never parkease.db)"""
import os, tempfile, threading, time
os.environ["PARKEASE_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["PARKEASE_RESET_PIN"] = "4321"
os.environ["PARKEASE_HISTORY"] = "0"  # 60,000 fake bookings per reset make tests slow; one test turns it back on
import pytest
import app as server

HOUR, MIN = 3_600_000, 60_000


@pytest.fixture(autouse=True)
def fresh():
    server.init_db(reset=True)
    server._fails.clear()
    yield


@pytest.fixture
def c():
    return server.app.test_client()


def login(c, email, pw="demo123"):
    r = c.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.json
    return {"Authorization": "Bearer " + r.json["token"]}


def future(h=3):
    return int(time.time() * 1000) + h * HOUR


def test_demo_logins_and_roles(c):
    for email, role in [("demo@parkease.pk", "driver"), ("owner@parkease.pk", "owner"), ("admin@parkease.pk", "admin")]:
        assert c.get("/api/me", headers=login(c, email)).json["user"]["role"] == role
    assert c.post("/api/auth/login", json={"email": "demo@parkease.pk", "password": "nope"}).status_code == 401
    assert c.get("/api/me").status_code == 401
    assert c.get("/api/me", headers={"Authorization": "Bearer fake"}).status_code == 401


def test_register_cannot_pick_admin_and_password_hidden(c):
    r = c.post("/api/auth/register", json={"name": "Ali", "email": "ali@x.pk", "password": "secret1", "role": "admin"})
    assert r.status_code == 400
    r = c.post("/api/auth/register", json={"name": "Ali", "email": "ali@x.pk", "password": "secret1"})
    assert r.status_code == 201 and r.json["user"]["role"] == "driver" and "pass_hash" not in r.json["user"]
    assert c.post("/api/auth/register", json={"name": "Ali", "email": "ALI@x.pk", "password": "secret1"}).status_code == 409


def test_login_throttle(c):
    for _ in range(8):
        c.post("/api/auth/login", json={"email": "demo@parkease.pk", "password": "bad"})
    assert c.post("/api/auth/login", json={"email": "demo@parkease.pk", "password": "demo123"}).status_code == 429


def test_role_permissions(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    assert c.get("/api/admin/users", headers=drv).status_code == 403
    assert c.get("/api/admin/users", headers=own).status_code == 403
    assert c.post("/api/admin/lots/lot-9/approval", headers=own, json={"status": "approved"}).status_code == 403
    # Sana (owner2) can't edit Bilal's lot
    assert c.patch("/api/lots/lot-1", headers=login(c, "sana.mallroad@parkease.pk"), json={"price": 1}).status_code in (400, 403)
    assert c.patch("/api/lots/lot-1", headers=login(c, "sana.mallroad@parkease.pk"), json={"price": 99}).status_code == 403
    # pending lot hidden from drivers, visible to its owner
    assert c.get("/api/lots/lot-9", headers=drv).status_code == 404
    assert c.get("/api/lots/lot-9", headers=own).status_code == 200
    assert "lot-9" not in [l["id"] for l in c.get("/api/lots", headers=drv).json["lots"]]


def test_shared_data_between_phones(c):
    a, b = login(c, "demo@parkease.pk"), login(c, "hamza.r@example.com")
    rev0 = c.get("/api/rev").json["rev"]
    r = c.post("/api/bookings", headers=a, json={"lotId": "lot-2", "stall": "B01", "start": future(), "hours": 2})
    assert r.status_code == 201, r.json
    assert c.get("/api/rev").json["rev"] > rev0  # other phones see a change
    lot = c.get(f"/api/lots/lot-2?start={future()}&hours=2", headers=b).json["lot"]
    bay = next(s for s in lot["stalls"] if s["num"] == "B01")
    assert bay["state"] == "reserved" and not bay["mine"]
    # the other driver can't book the same bay and time, nor see the booking
    assert c.post("/api/bookings", headers=b, json={"lotId": "lot-2", "stall": "B01", "start": future() + HOUR, "hours": 1}).status_code == 409
    assert c.get(f"/api/bookings/{r.json['booking']['id']}", headers=b).status_code == 404
    # the lot owner (Sana) sees it in her lot bookings
    sana = login(c, "sana.mallroad@parkease.pk")
    assert r.json["booking"]["id"] in [x["id"] for x in c.get("/api/bookings?scope=lots", headers=sana).json["bookings"]]


def test_two_phones_race_for_one_bay():
    tokens = []
    with server.app.test_client() as c:
        tokens = [login(c, e) for e in ("demo@parkease.pk", "hamza.r@example.com", "fatima.n@example.com", "danish.a@example.com")]
    start, results = future(5), []

    def go(h):
        with server.app.test_client() as cc:
            results.append(cc.post("/api/bookings", headers=h, json={"lotId": "lot-3", "stall": "C01", "start": start, "hours": 2}).status_code)
    ts = [threading.Thread(target=go, args=(h,)) for h in tokens]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(results) == [201, 409, 409, 409]


def test_booking_lifecycle_and_bill(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    start = int(time.time() * 1000)
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-6", "stall": "F01", "start": start, "hours": 2}).json["booking"]
    assert b["paid"] == min(100, b["total"]) and b["status"] == "confirmed"
    # a driver can't check themself in; the owner scans the pass
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=drv).status_code == 403
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own).status_code == 403  # no pass, no plate
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"sig": "fake"}).status_code == 403
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"sig": b["pass"]}).status_code == 200
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"sig": b["pass"]}).status_code == 409  # pass reuse blocked
    assert c.post(f"/api/bookings/{b['id']}/cancel", headers=drv).status_code == 400  # checked in: must check out
    assert c.post(f"/api/bookings/{b['id']}/extend", headers=drv, json={"hours": 1}).status_code == 200
    r = c.post(f"/api/bookings/{b['id']}/checkout", headers=drv).json
    q = r["receipt"]
    assert r["booking"]["status"] == "completed" and q["total"] == round(b["rate"] * 15 / 60)  # one 15-minute block
    assert q["refund"] == max(0, b["paid"] - q["total"])
    # now a review is allowed
    assert c.post("/api/lots/lot-6/reviews", headers=drv, json={"rating": 5, "text": "Easy"}).status_code == 200


def test_cancel_rules(c):
    drv = login(c, "demo@parkease.pk")
    far = c.post("/api/bookings", headers=drv, json={"lotId": "lot-5", "stall": "E01", "start": future(5), "hours": 1}).json["booking"]
    r = c.post(f"/api/bookings/{far['id']}/cancel", headers=drv).json["booking"]
    assert r["cancelFee"] == 0 and r["refunded"] == far["paid"]
    near = c.post("/api/bookings", headers=drv, json={"lotId": "lot-5", "stall": "E02", "start": int(time.time() * 1000) + 20 * MIN, "hours": 1}).json["booking"]
    r = c.post(f"/api/bookings/{near['id']}/cancel", headers=drv).json["booking"]
    assert r["cancelFee"] == 20 and r["refunded"] == near["paid"] - 20


def test_no_show_sweep(c):
    drv = login(c, "demo@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-5", "stall": "E03", "start": int(time.time() * 1000), "hours": 2}).json["booking"]
    with server.app.app_context():  # pretend arrival was 40 minutes ago
        server.db().execute("UPDATE bookings SET start=start-? WHERE id=?", (40 * MIN, b["id"]))
    got = c.get(f"/api/bookings/{b['id']}", headers=drv).json["booking"]
    assert got["status"] == "cancelled" and got["cancelFee"] == 50


def test_bad_input(c):
    drv = login(c, "demo@parkease.pk")
    for bad in [{"lotId": "lot-1", "stall": "A01", "start": 0, "hours": 1},
                {"lotId": "lot-1", "stall": "ZZ9", "start": future(), "hours": 1},
                {"lotId": "lot-1", "stall": "A01", "start": future(), "hours": 99},
                {"lotId": "lot-1", "stall": "A01", "start": "x", "hours": 1}]:
        assert c.post("/api/bookings", headers=drv, json=bad).status_code in (400, 404), bad
    assert c.post("/api/bookings", headers=drv, data="nope").status_code == 400


def test_owner_creates_lot_admin_approves(c):
    own, adm, drv = login(c, "owner@parkease.pk"), login(c, "admin@parkease.pk"), login(c, "demo@parkease.pk")
    r = c.post("/api/lots", headers=own, json={"name": "Test Lot", "address": "Main Blvd", "lat": 31.5, "lng": 74.3, "stalls": 5, "price": 80})
    assert r.status_code == 201 and r.json["lot"]["approval"] == "pending" and r.json["lot"]["total"] == 5
    lid = r.json["lot"]["id"]
    assert c.get(f"/api/lots/{lid}", headers=drv).status_code == 404
    assert c.post(f"/api/admin/lots/{lid}/approval", headers=adm, json={"status": "approved"}).status_code == 200
    assert c.get(f"/api/lots/{lid}", headers=drv).status_code == 200


def test_suspend_logs_user_out(c):
    adm, drv = login(c, "admin@parkease.pk"), login(c, "hamza.r@example.com")
    uid = c.get("/api/me", headers=drv).json["user"]["id"]
    assert c.patch(f"/api/admin/users/{uid}", headers=adm, json={"status": "suspended"}).status_code == 200
    assert c.get("/api/me", headers=drv).status_code == 401
    assert c.post("/api/auth/login", json={"email": "hamza.r@example.com", "password": "demo123"}).status_code == 403


def test_esp32_live_lot(c):
    assert c.post("/api/update", json={"device_key": "wrong", "slots": [0, 0, 0, 0]}).status_code == 401
    assert c.post("/api/update", json={"device_key": "parking-demo-123", "slots": [1, 0]}).status_code == 400
    assert c.post("/api/update", json={"device_key": "parking-demo-123", "slots": [1, 0, 1, 0]}).json["changed"] == 2
    lot = c.get("/api/lots/lot-esp32", headers=login(c, "demo@parkease.pk")).json["lot"]
    assert [s["state"] for s in lot["stalls"]] == ["occupied", "available", "occupied", "available"]
    assert c.get("/api/slots").json["free"] == 2


def test_cors_only_for_app_origins(c):
    assert c.get("/api/rev", headers={"Origin": "https://localhost"}).headers.get("Access-Control-Allow-Origin") == "https://localhost"
    assert c.get("/api/rev", headers={"Origin": "https://evil.example"}).headers.get("Access-Control-Allow-Origin") is None
    assert c.open("/api/bookings", method="OPTIONS", headers={"Origin": "https://localhost"}).status_code == 204


def test_admin_reset(c):
    adm = login(c, "admin@parkease.pk")
    c.post("/api/auth/register", json={"name": "Temp", "email": "t@x.pk", "password": "secret1"})
    assert c.post("/api/admin/reset", headers=adm).status_code == 403  # no PIN
    assert c.post("/api/admin/reset", headers=adm, json={"pin": "0000"}).status_code == 403
    assert c.post("/api/admin/reset", headers=adm, json={"pin": "4321"}).status_code == 200
    assert c.post("/api/auth/login", json={"email": "t@x.pk", "password": "secret1"}).status_code == 401


def test_pass_only_for_its_driver_and_plate_checkin(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-6", "stall": "F04", "start": future(0), "hours": 1, "vehicle": "lea-4821"}).json["booking"]
    assert "pass" not in c.get(f"/api/bookings/{b['id']}", headers=own).json["booking"]
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"plate": "XYZ-1"}).status_code == 403
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"plate": "LEA 4821"}).status_code == 200


def test_overstaying_car_keeps_its_bay(c):
    drv, other, own = login(c, "demo@parkease.pk"), login(c, "hamza.r@example.com"), login(c, "owner@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-6", "stall": "F05", "start": future(0), "hours": 1}).json["booking"]
    c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"sig": b["pass"]})
    with server.app.app_context():  # the booked hour ended 20 minutes ago; the car is still there
        server.db().execute("UPDATE bookings SET start=start-?, end=end-?, checked_in=checked_in-? WHERE id=?", (80 * MIN, 80 * MIN, 80 * MIN, b["id"]))
    bay = next(s for s in c.get("/api/lots/lot-6", headers=other).json["lot"]["stalls"] if s["num"] == "F05")
    assert bay["state"] == "occupied"
    r = c.post("/api/bookings", headers=other, json={"lotId": "lot-6", "stall": "F05", "start": future(0), "hours": 1})
    assert r.status_code == 409 and "still has a car" in r.json["error"]
    assert c.post("/api/bookings", headers=other, json={"lotId": "lot-6", "stall": "F05", "start": future(5), "hours": 1}).status_code == 201
    hist = c.get(f"/api/bookings/{b['id']}", headers=drv).json["booking"]["history"]
    assert any(h["text"].startswith("Overstay") for h in hist)


def free_bay(c, h, lot):
    return next(s["num"] for s in c.get(f"/api/lots/{lot}", headers=h).json["lot"]["stalls"] if s["state"] == "available")


def test_owner_cancel_is_free_for_driver(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-6", "stall": free_bay(c, drv, "lot-6"), "start": int(time.time() * 1000) + 20 * MIN, "hours": 1}).json["booking"]
    r = c.post(f"/api/bookings/{b['id']}/cancel", headers=own, json={"reason": "Bay blocked by repairs"}).json["booking"]
    assert r["cancelFee"] == 0 and r["refunded"] == b["paid"]
    assert "Bay blocked by repairs" in c.get("/api/notifications", headers=drv).json["notifications"][0]["text"]


def sensors(c, slots):
    return c.post("/api/update", json={"device_key": "parking-demo-123", "slots": slots}).json


def test_sensor_checks_in_and_out_and_opens_gate(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-esp32", "stall": "S02", "start": future(0), "hours": 1}).json["booking"]
    assert sensors(c, [0, 1, 0, 0])["open_gate"] is False
    got = c.get(f"/api/bookings/{b['id']}", headers=drv).json["booking"]
    assert got["status"] == "active"
    r = sensors(c, [0, 0, 0, 0])
    assert r["open_gate"] is True  # car left: barrier opens for the exit
    assert sensors(c, [0, 0, 0, 0])["open_gate"] is False  # only once
    assert c.get(f"/api/bookings/{b['id']}", headers=drv).json["booking"]["status"] == "completed"


def test_qr_checkin_at_live_lot_opens_gate(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-esp32", "stall": "S03", "start": future(0), "hours": 1}).json["booking"]
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=own, json={"sig": b["pass"]}).status_code == 200
    assert sensors(c, [0, 0, 0, 0])["open_gate"] is True


def test_wrong_bay_alert(c):
    drv, own = login(c, "demo@parkease.pk"), login(c, "owner@parkease.pk")
    c.post("/api/bookings", headers=drv, json={"lotId": "lot-esp32", "stall": "S04", "start": future(0), "hours": 1})
    sensors(c, [1, 0, 0, 0])  # unbooked bay
    sensors(c, [1, 0, 0, 0])
    texts = [n["text"] for n in c.get("/api/notifications", headers=own).json["notifications"]]
    assert any("S01" in t and "without a booking" in t for t in texts)


def test_daily_snapshot_and_demo_flag(c):
    login(c, "demo@parkease.pk")
    c.get("/api/me", headers=login(c, "demo@parkease.pk"))
    assert any(f.endswith(".db") for f in os.listdir(server.BACKUPS))
    assert c.get("/api/rev").json["demo"] is True


def test_gate_staff_scope(c):
    own, gate, drv = login(c, "owner@parkease.pk"), login(c, "gate@parkease.pk"), login(c, "demo@parkease.pk")
    assert c.get("/api/me", headers=gate).json["user"]["role"] == "staff"
    mine = {l["id"] for l in c.get("/api/lots?scope=mine", headers=gate).json["lots"]}
    assert "lot-1" in mine and "lot-11" not in mine  # Bilal's lots only
    assert c.get("/api/admin/stats", headers=gate).status_code == 403  # no revenue for guards
    assert c.patch("/api/lots/lot-1", headers=gate, json={"price": 10}).status_code == 403
    b = c.post("/api/bookings", headers=drv, json={"lotId": "lot-1", "stall": free_bay(c, drv, "lot-1"), "start": future(0), "hours": 1}).json["booking"]
    assert c.post(f"/api/bookings/{b['id']}/checkin", headers=gate, json={"sig": b["pass"]}).status_code == 200
    kpk = login(c, "gate.kpk@parkease.pk")
    assert c.post(f"/api/bookings/{b['id']}/checkout", headers=kpk).status_code == 404  # other owner's guard
    # owner adds and suspends a guard
    r = c.post("/api/staff", headers=own, json={"name": "New Guard", "email": "g2@x.pk", "password": "secret1"})
    assert r.status_code == 201 and r.json["user"]["role"] == "staff"
    g2 = login(c, "g2@x.pk", "secret1")
    assert c.patch(f"/api/staff/{r.json['user']['id']}", headers=own, json={"status": "suspended"}).status_code == 200
    assert c.get("/api/me", headers=g2).status_code == 401
    assert c.post("/api/staff", headers=drv, json={"name": "x", "email": "y@x.pk", "password": "secret1"}).status_code == 403


def test_walkin_bills_cash_at_exit(c):
    gate = login(c, "gate@parkease.pk")
    bay = free_bay(c, gate, "lot-6")
    r = c.post("/api/walkins", headers=gate, json={"lotId": "lot-6", "stall": bay, "plate": "lhr 123"})
    assert r.status_code == 201
    w = r.json["booking"]
    assert w["walkIn"] and w["status"] == "active" and w["paid"] == 0 and w["vehicle"] == "LHR123"
    assert c.post("/api/walkins", headers=gate, json={"lotId": "lot-6", "stall": bay, "plate": "ABC 1"}).status_code == 409
    out = c.post(f"/api/bookings/{w['id']}/checkout", headers=gate).json
    assert out["receipt"]["due"] == out["receipt"]["total"] > 0
    assert c.post("/api/walkins", headers=gate, json={"lotId": "lot-11", "stall": "P01", "plate": "ABC 1"}).status_code == 403


def test_monthly_pass(c):
    drv, gate, kpk = login(c, "hamza.r@example.com"), login(c, "gate@parkease.pk"), login(c, "gate.kpk@parkease.pk")
    r = c.post("/api/passes", headers=drv, json={"lotId": "lot-esp32", "plate": "ABC-777", "method": "easypaisa"})
    assert r.status_code == 201
    p = r.json["pass"]
    assert p["valid"] and p["daysLeft"] == 30 and p["price"] == 50 * 30
    assert c.post("/api/passes", headers=drv, json={"lotId": "lot-esp32", "plate": "ABC-777"}).status_code == 409
    assert c.post(f"/api/passes/{p['id']}/scan", headers=gate, json={"sig": "nope"}).status_code == 403
    check = c.post(f"/api/passes/{p['id']}/scan", headers=gate, json={"sig": p["pass"]}).json
    assert check["pass"]["valid"] and check["pass"]["uses"] == 0 and check["booking"] is None  # only checked
    before = c.get("/api/lots/lot-esp32", headers=drv).json["lot"]["available"]
    r = c.post(f"/api/passes/{p['id']}/scan", headers=gate, json={"sig": p["pass"], "stall": "S01"}).json
    ok, entry = r["pass"], r["booking"]
    assert ok["uses"] == 1 and "pass" not in ok and entry["status"] == "active" and entry["stall"] == "S01" and entry["total"] == 0
    assert c.get("/api/lots/lot-esp32", headers=drv).json["lot"]["available"] == before - 1  # the pass car takes its bay
    assert c.post(f"/api/passes/{p['id']}/scan", headers=gate, json={"sig": p["pass"], "stall": "S02"}).status_code == 409  # already inside
    assert sensors(c, [0, 0, 0, 0])["open_gate"] is True  # live lot barrier opened for the pass
    assert c.post(f"/api/bookings/{entry['id']}/checkout", headers=drv).json["receipt"]["total"] == 0
    assert c.post(f"/api/passes/{p['id']}/scan", headers=kpk, json={"sig": p["pass"]}).status_code == 404
    assert any(x["id"] == p["id"] for x in c.get("/api/passes", headers=gate).json["passes"])


def test_payment_methods(c):
    drv = login(c, "demo@parkease.pk")
    bad = c.post("/api/bookings", headers=drv, json={"lotId": "lot-5", "stall": free_bay(c, drv, "lot-5"), "start": future(3), "hours": 1, "method": "bitcoin"})
    assert bad.status_code == 400
    ok = c.post("/api/bookings", headers=drv, json={"lotId": "lot-5", "stall": free_bay(c, drv, "lot-5"), "start": future(3), "hours": 1, "method": "easypaisa"}).json["booking"]
    assert ok["method"] == "easypaisa" and "Easypaisa" in ok["history"][0]["text"]


def test_occupancy_and_history(c):
    os.environ["PARKEASE_HISTORY"] = "1"
    try:
        server.init_db(reset=True)
    finally:
        os.environ["PARKEASE_HISTORY"] = "0"
    own, drv = login(c, "owner@parkease.pk"), login(c, "demo@parkease.pk")
    assert len(c.get("/api/bookings", headers=drv).json["bookings"]) < 50  # fake history is on the hidden account
    o = c.get("/api/lots/lot-1/occupancy", headers=own).json
    assert len(o["grid"]) == 7 and len(o["grid"][0]) == 24 and o["busiest"]["share"] > 0
    assert c.get("/api/lots/lot-1/occupancy", headers=drv).status_code == 403
    assert c.get("/api/admin/stats", headers=own).json["revenue30"] > 10000


def test_old_database_is_upgraded(tmp_path):
    import sqlite3
    old = tmp_path / "old.db"
    con = sqlite3.connect(old)
    con.execute("CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT, role TEXT NOT NULL CHECK(role IN('driver','owner','admin')), "
                "vehicle TEXT DEFAULT '', business TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', pass_hash TEXT NOT NULL, created INTEGER NOT NULL)")
    con.execute("INSERT INTO users VALUES('u1','A','a@x.pk','','owner','','','active','h',1)")
    con.commit(); con.close()
    server.DB_PATH, keep = str(old), server.DB_PATH
    try:
        server.init_db()
        con = sqlite3.connect(old)
        assert "'staff'" in con.execute("SELECT sql FROM sqlite_master WHERE name='users'").fetchone()[0]
        assert con.execute("SELECT name, employer_id FROM users WHERE id='u1'").fetchone() == ("A", None)
        assert con.execute("SELECT 1 FROM sqlite_master WHERE name='passes'").fetchone()
    finally:
        server.DB_PATH = keep


def test_bad_numbers_in_address(c):
    drv = login(c, "demo@parkease.pk")
    assert c.get("/api/lots?hours=abc", headers=drv).status_code == 400
    assert c.get("/api/lots/lot-1?start=x", headers=drv).status_code == 400


def test_walkin_never_overstays(c):
    gate = login(c, "gate@parkease.pk")
    w = c.post("/api/walkins", headers=gate, json={"lotId": "lot-6", "stall": free_bay(c, gate, "lot-6"), "plate": "LHR 1"}).json["booking"]
    with server.app.app_context():
        server.db().execute("UPDATE bookings SET start=start-?, end=end-?, checked_in=checked_in-? WHERE id=?", (70 * MIN, 70 * MIN, 70 * MIN, w["id"]))
    c.get("/api/me", headers=gate)
    assert not any("ended" in n["text"] for n in c.get("/api/notifications", headers=gate).json["notifications"])


def test_login_block_is_per_address(c):
    for _ in range(8):
        c.post("/api/auth/login", json={"email": "owner@parkease.pk", "password": "x"}, headers={"X-Real-IP": "10.0.0.66"})
    assert c.post("/api/auth/login", json={"email": "owner@parkease.pk", "password": "demo123"}, headers={"X-Real-IP": "10.0.0.66"}).status_code == 429
    assert c.post("/api/auth/login", json={"email": "owner@parkease.pk", "password": "demo123"}, headers={"X-Real-IP": "10.0.0.7"}).status_code == 200
    for i in range(30):  # guessing from many addresses still gets stopped
        c.post("/api/auth/login", json={"email": "admin@parkease.pk", "password": "x"}, headers={"X-Real-IP": f"10.1.0.{i}"})
    assert c.post("/api/auth/login", json={"email": "admin@parkease.pk", "password": "demo123"}, headers={"X-Real-IP": "10.2.0.1"}).status_code == 429


def test_bookings_now_scope(c):
    drv = login(c, "demo@parkease.pk")
    now = c.get("/api/bookings?scope=now", headers=drv).json["bookings"]
    assert now and all(b["status"] in ("confirmed", "active") for b in now)
    assert len(now) < len(c.get("/api/bookings", headers=drv).json["bookings"])


def test_reports_scoped_by_role(c):
    t = int(time.time() * 1000)
    rng = f"from=0&to={t + 40 * 86_400_000}"
    drv = c.get(f"/api/reports?{rng}", headers=login(c, "demo@parkease.pk")).json
    assert drv["rows"] and all(r["userName"] == "Ayesha Khan" for r in drv["rows"])
    assert drv["summary"]["passesSold"] == 1 and drv["options"] == {}
    own = c.get(f"/api/reports?{rng}", headers=login(c, "owner@parkease.pk")).json
    mine = {l["id"] for l in own["options"]["lots"]}
    assert own["rows"] and all(r["lotId"] in mine for r in own["rows"]) and "lot-2" not in mine
    one = c.get(f"/api/reports?{rng}&lot=lot-1", headers=login(c, "owner@parkease.pk")).json
    assert one["rows"] and {r["lotId"] for r in one["rows"]} == {"lot-1"}
    # an owner asking for someone else's lot gets nothing, not their data
    assert c.get(f"/api/reports?{rng}&lot=lot-2", headers=login(c, "owner@parkease.pk")).json["rowCount"] == 0
    adm = c.get(f"/api/reports?{rng}", headers=login(c, "admin@parkease.pk")).json
    assert adm["rowCount"] > own["rowCount"] and "Peshawar" in adm["options"]["cities"]
    psh = c.get(f"/api/reports?{rng}&city=Peshawar", headers=login(c, "admin@parkease.pk")).json
    assert psh["rows"] and all(r["city"] == "Peshawar" for r in psh["rows"])
    done = c.get(f"/api/reports?{rng}&status=completed&method=jazzcash", headers=login(c, "admin@parkease.pk")).json
    assert all(r["status"] == "completed" and r["method"] == "jazzcash" for r in done["rows"])
    assert sum(d["bookings"] for d in adm["perDay"]) == adm["rowCount"] == sum(l["bookings"] for l in adm["perLot"])
    assert c.get("/api/reports?status=nope", headers=login(c, "admin@parkease.pk")).status_code == 400
    assert c.get("/api/reports?from=abc", headers=login(c, "admin@parkease.pk")).status_code == 400


def test_reports_staff_today_only_and_csv(c):
    st = login(c, "gate@parkease.pk")
    r = c.get("/api/reports?from=0", headers=st).json  # asks for all time, gets today
    assert time.localtime(r["start"] / 1000)[:3] == time.localtime()[:3] and r["summary"]["passSales"] == 0
    assert all(x["lotId"] in ("lot-1", "lot-3", "lot-4", "lot-6", "lot-9", "lot-esp32") for x in r["rows"])
    csv = c.get(f"/api/reports?from=0&to={int(time.time() * 1000) + 40 * 86_400_000}&format=csv", headers=login(c, "owner@parkease.pk"))
    assert csv.status_code == 200 and csv.mimetype == "text/csv" and "attachment" in csv.headers["Content-Disposition"]
    lines = csv.get_data(as_text=True).lstrip("\ufeff").splitlines()
    assert lines[0].startswith("Booking,Date") and len(lines) - 1 == c.get(f"/api/reports?from=0&to={int(time.time() * 1000) + 40 * 86_400_000}", headers=login(c, "owner@parkease.pk")).json["rowCount"]
    assert c.get("/api/reports").status_code == 401
