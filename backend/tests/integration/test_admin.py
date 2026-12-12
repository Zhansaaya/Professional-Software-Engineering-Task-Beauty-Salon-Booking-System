"""Administrator workflows: services, schedules, statuses, overview, customers, settings."""

from datetime import UTC, datetime, time, timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.models import Appointment, AuditEvent

from .conftest import TZ, at, booking_payload, future_day, iso


def test_create_and_update_service_with_validation(admin_client: TestClient):
    bad = admin_client.post(
        "/api/v1/admin/services", json={"slug": "x", "name": "X", "price_minor": -1, "duration_minutes": 30}
    )
    assert bad.status_code == 422
    bad = admin_client.post(
        "/api/v1/admin/services", json={"slug": "x", "name": "X", "price_minor": 100, "duration_minutes": 7}
    )
    assert bad.status_code == 422
    res = admin_client.post(
        "/api/v1/admin/services",
        json={"slug": "gloss", "name": "Gloss", "price_minor": 500000, "duration_minutes": 30, "buffer_minutes": 10},
    )
    assert res.status_code == 201, res.text
    sid = res.json()["id"]
    dup = admin_client.post(
        "/api/v1/admin/services", json={"slug": "gloss", "name": "G", "price_minor": 1, "duration_minutes": 30}
    )
    assert dup.status_code == 409
    upd = admin_client.patch(f"/api/v1/admin/services/{sid}", json={"is_active": False, "price_minor": 600000})
    assert upd.status_code == 200
    assert upd.json()["is_active"] is False and upd.json()["price_minor"] == 600000
    public = TestClient(app).get("/api/v1/services").json()
    assert all(s["id"] != sid for s in public)
    with_inactive = TestClient(app).get("/api/v1/services", params={"include_inactive": True}).json()
    assert any(s["id"] == sid and not s["is_bookable"] for s in with_inactive)


def test_schedule_rejects_overlaps_and_breaks_outside_hours(admin_client, catalog):
    sid = catalog["anna"].id
    overlapping = {
        "working_hours": [
            {"weekday": 0, "start_time": "10:00", "end_time": "14:00"},
            {"weekday": 0, "start_time": "13:00", "end_time": "18:00"},
        ],
        "breaks": [],
    }
    res = admin_client.put(f"/api/v1/admin/specialists/{sid}/schedule", json=overlapping)
    assert res.status_code == 422 and res.json()["error"]["code"] == "overlapping_schedule"
    outside = {
        "working_hours": [{"weekday": 0, "start_time": "10:00", "end_time": "14:00"}],
        "breaks": [{"weekday": 0, "start_time": "15:00", "end_time": "15:30"}],
    }
    res = admin_client.put(f"/api/v1/admin/specialists/{sid}/schedule", json=outside)
    assert res.status_code == 422 and res.json()["error"]["code"] == "break_outside_hours"
    inverted = {"working_hours": [{"weekday": 0, "start_time": "14:00", "end_time": "10:00"}], "breaks": []}
    assert admin_client.put(f"/api/v1/admin/specialists/{sid}/schedule", json=inverted).status_code == 422
    ok = {
        "working_hours": [
            {"weekday": 0, "start_time": "10:00", "end_time": "13:00"},
            {"weekday": 0, "start_time": "14:00", "end_time": "18:00"},
        ],
        "breaks": [{"weekday": 0, "start_time": "11:00", "end_time": "11:15"}],
    }
    res = admin_client.put(f"/api/v1/admin/specialists/{sid}/schedule", json=ok)
    assert res.status_code == 200, res.text
    assert len(res.json()["working_hours"]) == 2


def test_assign_services_controls_eligibility(admin_client, catalog):
    sid = catalog["anna"].id
    res = admin_client.put(
        f"/api/v1/admin/specialists/{sid}/services", json={"service_ids": [str(catalog["other_service"].id)]}
    )
    assert res.status_code == 200
    payload = booking_payload(catalog["service"].id, at(future_day(), 10), sid)
    res = TestClient(app).post("/api/v1/bookings", json=payload)
    assert res.status_code == 422 and res.json()["error"]["code"] == "specialist_not_eligible"


def test_time_off_conflicting_with_bookings_is_rejected(admin_client, catalog):
    day = future_day()
    TestClient(app).post(
        "/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10), catalog["anna"].id)
    )
    res = admin_client.post(
        f"/api/v1/admin/specialists/{catalog['anna'].id}/time-off",
        json={"starts_at": iso(at(day, 9)), "ends_at": iso(at(day, 12)), "reason": "Training"},
    )
    assert res.status_code == 409 and res.json()["error"]["code"] == "time_off_conflicts"
    res = admin_client.post(
        f"/api/v1/admin/specialists/{catalog['anna'].id}/time-off",
        json={"starts_at": iso(at(day, 14)), "ends_at": iso(at(day, 18)), "reason": "Training"},
    )
    assert res.status_code == 201


def _past_appointment(db, catalog, status: str = "confirmed", hours_ago: int = 3) -> Appointment:
    start = datetime.now(UTC).replace(microsecond=0) - timedelta(hours=hours_ago)
    appt = Appointment(
        reference=f"BK-PAST{hours_ago:04d}",
        contact_name="Past Client",
        contact_email="past@example.com",
        service_id=catalog["service"].id,
        specialist_id=catalog["anna"].id,
        starts_at=start,
        ends_at=start + timedelta(hours=1),
        blocked_until=start + timedelta(hours=1),
        service_name_snapshot="Haircut",
        specialist_name_snapshot="Anna",
        price_minor_snapshot=1_200_000,
        currency_snapshot="KZT",
        duration_minutes_snapshot=60,
        status=status,
    )
    db.add(appt)
    db.commit()
    return appt


def test_status_transitions_and_revenue(db, admin_client, catalog):
    appt = _past_appointment(db, catalog)
    url = f"/api/v1/admin/appointments/{appt.id}"
    res = admin_client.post(f"{url}/status", json={"status": "completed", "is_paid": True})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "completed" and res.json()["is_paid"] is True
    assert admin_client.post(f"{url}/status", json={"status": "cancelled"}).status_code == 409
    overview = admin_client.get("/api/v1/admin/overview").json()
    local_month = datetime.now(TZ).month
    if appt.starts_at.astimezone(TZ).month == local_month:
        assert overview["completed_visits"] == 1
        assert overview["revenue_paid_minor"] == 1_200_000
    assert db.query(AuditEvent).filter_by(action="appointment.status_changed").count() == 1


def test_unpaid_and_cancelled_not_counted_as_revenue(db, admin_client, catalog):
    unpaid = _past_appointment(db, catalog, hours_ago=3)
    cancelled = _past_appointment(db, catalog, hours_ago=6)
    admin_client.post(f"/api/v1/admin/appointments/{unpaid.id}/status", json={"status": "completed", "is_paid": False})
    admin_client.post(f"/api/v1/admin/appointments/{cancelled.id}/status", json={"status": "cancelled"})
    overview = admin_client.get("/api/v1/admin/overview").json()
    assert overview["revenue_paid_minor"] == 0


def test_cannot_complete_future_or_cancelled(admin_client, catalog):
    res = TestClient(app).post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    aid = res.json()["appointment"]["id"]
    res = admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "confirmed"})
    assert res.status_code == 200
    res = admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "completed"})
    assert res.status_code == 409 and res.json()["error"]["code"] == "appointment_not_started"
    assert (
        admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "cancelled"}).status_code == 200
    )
    res = admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "completed"})
    assert res.status_code == 409 and res.json()["error"]["code"] == "invalid_status_transition"


def test_payment_only_for_completed(admin_client, catalog):
    res = TestClient(app).post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    aid = res.json()["appointment"]["id"]
    res = admin_client.post(f"/api/v1/admin/appointments/{aid}/payment", json={"is_paid": True})
    assert res.status_code == 422


def test_admin_reschedule_to_other_specialist_and_conflict(admin_client, catalog):
    day = future_day()
    a = (
        TestClient(app)
        .post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10), catalog["anna"].id))
        .json()
    )
    TestClient(app).post(
        "/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 11), catalog["bella"].id)
    )
    aid = a["appointment"]["id"]
    clash = admin_client.post(
        f"/api/v1/admin/appointments/{aid}/reschedule",
        json={"starts_at": iso(at(day, 11)), "specialist_id": str(catalog["bella"].id)},
    )
    assert clash.status_code == 409
    ok = admin_client.post(
        f"/api/v1/admin/appointments/{aid}/reschedule",
        json={"starts_at": iso(at(day, 15)), "specialist_id": str(catalog["bella"].id)},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["specialist_id"] == str(catalog["bella"].id)
    assert ok.json()["specialist_name"] == "Bella"


def test_admin_list_filters_and_pagination(admin_client, catalog):
    day = future_day()
    for hour in (10, 11, 12):
        TestClient(app).post(
            "/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, hour), catalog["anna"].id)
        )
    res = admin_client.get(
        "/api/v1/admin/appointments",
        params={"date_from": day.isoformat(), "date_to": day.isoformat(), "page_size": 2, "status": "pending"},
    )
    body = res.json()
    assert res.status_code == 200 and body["total"] == 3 and len(body["items"]) == 2
    res = admin_client.get("/api/v1/admin/appointments", params={"specialist_id": str(catalog["bella"].id)})
    assert res.json()["total"] == 0


def test_calendar_uses_salon_local_dates(admin_client, catalog, db):
    """An appointment at 00:30 local time belongs to that local date even though it is the previous UTC day."""
    from app.models import BusinessHours, WorkingHours

    day = future_day()
    for bh in db.query(BusinessHours).all():
        bh.open_time = time(0, 0)
    for wh in db.query(WorkingHours).filter_by(specialist_id=catalog["anna"].id).all():
        wh.start_time = time(0, 0)
    db.commit()
    start = at(day, 0, 30)
    assert start.astimezone(UTC).date() == day - timedelta(days=1)
    res = TestClient(app).post(
        "/api/v1/bookings", json=booking_payload(catalog["service"].id, start, catalog["anna"].id)
    )
    assert res.status_code == 201, res.text
    cal = admin_client.get("/api/v1/admin/calendar", params={"start": day.isoformat(), "end": day.isoformat()}).json()
    assert [a["reference"] for a in cal] == [res.json()["appointment"]["reference"]]
    prev = admin_client.get(
        "/api/v1/admin/calendar",
        params={"start": (day - timedelta(days=1)).isoformat(), "end": (day - timedelta(days=1)).isoformat()},
    ).json()
    assert prev == []


def test_customers_list_and_history(admin_client, catalog):
    day = future_day()
    TestClient(app).post(
        "/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 10), email="Repeat@Example.com")
    )
    TestClient(app).post(
        "/api/v1/bookings", json=booking_payload(catalog["service"].id, at(day, 11), email="repeat@example.com")
    )
    res = admin_client.get("/api/v1/admin/customers", params={"q": "repeat"})
    assert res.status_code == 200
    items = res.json()["items"]
    assert len(items) == 1 and items[0]["visits"] == 2
    assert "password" not in str(items[0]).lower()
    history = admin_client.get("/api/v1/admin/customers/history", params={"email": "repeat@example.com"}).json()
    assert len(history["appointments"]) == 2


def test_settings_validation_and_audit(db, admin_client):
    current = admin_client.get("/api/v1/admin/settings").json()
    bad = dict(current, timezone="+05:00")
    assert admin_client.put("/api/v1/admin/settings", json=bad).status_code == 422
    good = dict(current, salon_name="Atelier", timezone="Europe/Berlin", cancellation_deadline_hours=12)
    res = admin_client.put("/api/v1/admin/settings", json=good)
    assert res.status_code == 200 and res.json()["timezone"] == "Europe/Berlin"
    assert TestClient(app).get("/api/v1/salon").json()["salon_name"] == "Atelier"
    assert db.query(AuditEvent).filter_by(action="settings.updated").count() == 1


def test_specialist_account_creation(admin_client, catalog):
    res = admin_client.post(
        f"/api/v1/admin/specialists/{catalog['anna'].id}/account",
        json={"email": "anna@example.com", "password": "Specialist-pass-1"},
    )
    assert res.status_code == 201, res.text
    c = TestClient(app)
    login = c.post("/api/v1/auth/login", json={"email": "anna@example.com", "password": "Specialist-pass-1"})
    assert login.json()["user"]["role"] == "specialist"
    assert login.json()["user"]["specialist_id"] == str(catalog["anna"].id)
