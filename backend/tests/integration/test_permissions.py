"""Role-based access control and resource-level authorisation."""

from fastapi.testclient import TestClient

from app.domain.status import Role
from app.main import app
from app.models import Specialist

from .conftest import at, booking_payload, future_day, login, make_user


def test_admin_endpoints_require_auth(client: TestClient):
    for path in (
        "/api/v1/admin/overview",
        "/api/v1/admin/appointments",
        "/api/v1/admin/customers",
        "/api/v1/admin/settings",
    ):
        res = client.get(path)
        assert res.status_code == 401, path


def test_customer_cannot_access_admin(db):
    user = make_user(db, Role.CUSTOMER)
    c = login(TestClient(app), user["email"])
    assert c.get("/api/v1/admin/overview").status_code == 403
    assert (
        c.post(
            "/api/v1/admin/services", json={"slug": "x", "name": "X", "price_minor": 1, "duration_minutes": 30}
        ).status_code
        == 403
    )


def test_specialist_cannot_manage_services_or_prices(db, catalog):
    user = make_user(db, Role.SPECIALIST)
    spec = db.get(Specialist, catalog["anna"].id)
    spec.user_id = user["id"]
    db.commit()
    c = login(TestClient(app), user["email"])
    res = c.patch(f"/api/v1/admin/services/{catalog['service'].id}", json={"price_minor": 1})
    assert res.status_code == 403
    assert c.get("/api/v1/admin/settings").status_code == 403


def test_specialist_sees_only_own_appointments(db, client, catalog):
    day = future_day()
    a = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10), catalog["anna"].id))
    b = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10), catalog["bella"].id))
    assert a.status_code == b.status_code == 201

    user = make_user(db, Role.SPECIALIST)
    spec = db.get(Specialist, catalog["anna"].id)
    spec.user_id = user["id"]
    db.commit()
    c = login(TestClient(app), user["email"])
    res = c.get("/api/v1/specialist/appointments", params={"start": day.isoformat(), "days": 1})
    assert res.status_code == 200
    refs = {item["reference"] for item in res.json()}
    assert refs == {a.json()["appointment"]["reference"]}

    other_id = b.json()["appointment"]["id"]
    res = c.post(f"/api/v1/specialist/appointments/{other_id}/status", json={"status": "confirmed"})
    assert res.status_code == 404
    own_id = a.json()["appointment"]["id"]
    assert c.post(f"/api/v1/specialist/appointments/{own_id}/status", json={"status": "confirmed"}).status_code == 200


def test_specialist_without_profile_is_denied(db):
    user = make_user(db, Role.SPECIALIST)
    c = login(TestClient(app), user["email"])
    res = c.get("/api/v1/specialist/appointments")
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "no_specialist_profile"


def test_customer_sees_only_own_bookings(db, catalog):
    alice = make_user(db, Role.CUSTOMER, "alice@example.com")
    bob = make_user(db, Role.CUSTOMER, "bob@example.com")
    ca = login(TestClient(app), alice["email"])
    cb = login(TestClient(app), bob["email"])
    day = future_day()
    res = ca.post(
        "/api/v1/bookings",
        json={
            "service_id": str(catalog["service"].id),
            "starts_at": booking_payload(catalog["service"].id, at(day, 11))["starts_at"],
        },
    )
    assert res.status_code == 201, res.text
    ref = res.json()["appointment"]["reference"]
    assert [a["reference"] for a in ca.get("/api/v1/me/appointments").json()] == [ref]
    assert cb.get("/api/v1/me/appointments").json() == []
    assert cb.get(f"/api/v1/bookings/{ref}").status_code == 404
    assert cb.post(f"/api/v1/bookings/{ref}/cancel", json={}).status_code == 404
    assert ca.get(f"/api/v1/bookings/{ref}").status_code == 200


def test_booking_lookup_requires_valid_token(client, catalog):
    day = future_day()
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10)))
    ref, token = res.json()["appointment"]["reference"], res.json()["manage_token"]
    anon = TestClient(app)
    assert anon.get(f"/api/v1/bookings/{ref}").status_code == 404
    assert anon.get(f"/api/v1/bookings/{ref}", headers={"X-Booking-Token": "wrong"}).status_code == 404
    assert anon.get("/api/v1/bookings/BK-UNKNOWN1", headers={"X-Booking-Token": token}).status_code == 404
    ok = anon.get(f"/api/v1/bookings/{ref}", headers={"X-Booking-Token": token})
    assert ok.status_code == 200
    assert ok.json()["reference"] == ref


def test_manage_token_not_stored_in_plaintext(db, client, catalog):
    from app.models import Appointment

    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    token = res.json()["manage_token"]
    appt = db.query(Appointment).one()
    assert appt.manage_token_hash != token and len(appt.manage_token_hash) == 64


def test_expired_manage_token_rejected(db, client, catalog):
    from datetime import UTC, datetime, timedelta

    from app.models import Appointment

    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    ref, token = res.json()["appointment"]["reference"], res.json()["manage_token"]
    appt = db.query(Appointment).one()
    appt.manage_token_expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db.commit()
    assert TestClient(app).get(f"/api/v1/bookings/{ref}", headers={"X-Booking-Token": token}).status_code == 404
