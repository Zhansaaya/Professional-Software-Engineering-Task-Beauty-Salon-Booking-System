"""Availability, booking creation, conflicts, concurrency, cancellation and rescheduling."""

import threading
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.main import app
from app.models import Appointment, AuditEvent, SalonClosure, SalonSettings, Service, TimeOff

from .conftest import TZ, at, booking_payload, future_day, iso


def slots(client, service_id, day, specialist_id=None):
    params = {"service_id": str(service_id), "date": day.isoformat()}
    if specialist_id:
        params["specialist_id"] = str(specialist_id)
    res = client.get("/api/v1/availability/slots", params=params)
    assert res.status_code == 200, res.text
    return res.json()


def test_slots_respect_hours_and_breaks(client, catalog):
    data = slots(client, catalog["service"].id, future_day(), catalog["anna"].id)
    assert data["timezone"] == "Asia/Almaty"
    times = [s["local_time"] for s in data["slots"]]
    assert times[0] == "10:00"
    assert times[-1] == "17:00"
    assert "12:30" not in times and "13:00" not in times and "13:30" not in times
    assert all(s["starts_at"].endswith("Z") for s in data["slots"])


def test_slots_any_specialist_lists_ids(client, catalog):
    data = slots(client, catalog["service"].id, future_day())
    first = data["slots"][0]
    assert set(first["specialist_ids"]) == {str(catalog["anna"].id), str(catalog["bella"].id)}


def test_slots_reject_past_and_far_dates(client, catalog):
    past = datetime.now(TZ).date() - timedelta(days=1)
    res = client.get(
        "/api/v1/availability/slots", params={"service_id": str(catalog["service"].id), "date": past.isoformat()}
    )
    assert res.status_code == 422 and res.json()["error"]["code"] == "date_in_past"
    far = datetime.now(TZ).date() + timedelta(days=400)
    res = client.get(
        "/api/v1/availability/slots", params={"service_id": str(catalog["service"].id), "date": far.isoformat()}
    )
    assert res.status_code == 422 and res.json()["error"]["code"] == "date_too_far"


def test_closure_and_time_off_remove_slots(db, client, catalog):
    day = future_day()
    db.add(SalonClosure(date=day, reason="Holiday"))
    db.add(
        TimeOff(
            specialist_id=catalog["anna"].id,
            starts_at=at(day + timedelta(days=1), 0),
            ends_at=at(day + timedelta(days=2), 0),
        )
    )
    db.commit()
    assert slots(client, catalog["service"].id, day)["slots"] == []
    assert slots(client, catalog["service"].id, day + timedelta(days=1), catalog["anna"].id)["slots"] == []
    assert slots(client, catalog["service"].id, day + timedelta(days=1), catalog["bella"].id)["slots"] != []


def test_create_booking_uses_server_side_price_and_duration(db, client, catalog):
    payload = booking_payload(catalog["service"].id, at(future_day(), 10), catalog["anna"].id)
    payload["price_minor"] = 1  # ignored: unknown fields are never trusted
    payload["ends_at"] = iso(at(future_day(), 10, 5))
    res = client.post("/api/v1/bookings", json=payload)
    assert res.status_code == 201, res.text
    appt = res.json()["appointment"]
    assert appt["price_minor"] == 1_200_000
    assert appt["currency"] == "KZT"
    assert appt["duration_minutes"] == 60
    assert appt["status"] == "pending"
    assert appt["reference"].startswith("BK-")
    assert res.json()["manage_url"].endswith(f"/manage/{appt['reference']}#token={res.json()['manage_token']}")
    start = datetime.fromisoformat(appt["starts_at"].replace("Z", "+00:00"))
    end = datetime.fromisoformat(appt["ends_at"].replace("Z", "+00:00"))
    assert end - start == timedelta(minutes=60)
    assert db.query(AuditEvent).filter_by(action="appointment.created").count() == 1


def test_booking_any_specialist_assigns_free_one(client, catalog):
    start = at(future_day(), 10)
    first = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, start))
    second = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, start))
    third = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, start))
    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["appointment"]["specialist_id"] != second.json()["appointment"]["specialist_id"]
    assert third.status_code == 409
    assert third.json()["error"]["code"] == "slot_unavailable"


def test_overlapping_booking_rejected_but_back_to_back_allowed(client, catalog):
    sid, spec = catalog["service"].id, catalog["anna"].id
    day = future_day()
    assert client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 10), spec)).status_code == 201
    overlap = client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 10, 30), spec))
    assert overlap.status_code == 409
    assert client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 11), spec)).status_code == 201


def test_buffer_time_blocks_following_slot(db, client, catalog):
    service = db.get(Service, catalog["service"].id)
    service.buffer_minutes = 30
    db.commit()
    day = future_day()
    assert (
        client.post("/api/v1/bookings", json=booking_payload(service.id, at(day, 10), catalog["anna"].id)).status_code
        == 201
    )
    assert (
        client.post("/api/v1/bookings", json=booking_payload(service.id, at(day, 11), catalog["anna"].id)).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/bookings", json=booking_payload(service.id, at(day, 11, 30), catalog["anna"].id)
        ).status_code
        == 201
    )


def test_booking_validations(client, catalog):
    sid = catalog["service"].id
    day = future_day()
    # in a break
    assert (
        client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 13), catalog["anna"].id)).status_code == 409
    )
    # outside working hours
    assert (
        client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 17, 30), catalog["anna"].id)).status_code
        == 409
    )
    # not aligned to the slot grid
    assert (
        client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 10, 7), catalog["anna"].id)).status_code
        == 409
    )
    # in the past
    past = booking_payload(sid, datetime.now(UTC) - timedelta(hours=2), catalog["anna"].id)
    res = client.post("/api/v1/bookings", json=past)
    assert res.status_code == 422 and res.json()["error"]["code"] == "start_in_past"
    # naive timestamp
    naive = booking_payload(sid, at(day, 10), catalog["anna"].id)
    naive["starts_at"] = naive["starts_at"].rstrip("Z")
    assert client.post("/api/v1/bookings", json=naive).status_code == 422
    # specialist not eligible for the service
    other = booking_payload(catalog["other_service"].id, at(day, 10), catalog["anna"].id)
    res = client.post("/api/v1/bookings", json=other)
    assert res.status_code == 422 and res.json()["error"]["code"] == "specialist_not_eligible"
    # notes too long
    long_notes = booking_payload(sid, at(day, 10), catalog["anna"].id)
    long_notes["notes"] = "x" * 501
    assert client.post("/api/v1/bookings", json=long_notes).status_code == 422


def test_inactive_service_not_bookable(db, client, catalog):
    service = db.get(Service, catalog["service"].id)
    service.is_active = False
    db.commit()
    res = client.post("/api/v1/bookings", json=booking_payload(service.id, at(future_day(), 10)))
    assert res.status_code == 422 and res.json()["error"]["code"] == "service_unavailable"


def test_guest_booking_can_be_disabled(db, client, catalog):
    db.get(SalonSettings, 1).allow_guest_booking = False
    db.commit()
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    assert res.status_code == 401 and res.json()["error"]["code"] == "guest_booking_disabled"


def test_concurrent_requests_only_one_wins(client, catalog):
    """Eight simultaneous requests for one specialist and slot: exactly one succeeds."""
    payload = booking_payload(catalog["service"].id, at(future_day(), 15), catalog["anna"].id)
    barrier = threading.Barrier(8)
    results: list[int] = []
    lock = threading.Lock()

    def attempt() -> None:
        local_client = TestClient(app)
        barrier.wait()
        code = local_client.post("/api/v1/bookings", json=payload).status_code
        with lock:
            results.append(code)

    threads = [threading.Thread(target=attempt) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results).count(201) == 1
    assert all(code == 409 for code in results if code != 201)


def test_database_constraint_blocks_overlap_even_without_service_layer(db, catalog):
    start = at(future_day(), 10)

    def row(ref: str, offset_minutes: int) -> dict:
        s = start + timedelta(minutes=offset_minutes)
        return {
            "ref": ref,
            "svc": catalog["service"].id,
            "spec": catalog["anna"].id,
            "s": s,
            "e": s + timedelta(hours=1),
        }

    sql = text(
        "INSERT INTO appointments (reference, contact_name, contact_email, service_id, specialist_id, starts_at, "
        "ends_at, blocked_until, service_name_snapshot, specialist_name_snapshot, price_minor_snapshot, "
        "currency_snapshot, duration_minutes_snapshot, status) VALUES (:ref, 'x', 'x@example.com', :svc, :spec, "
        ":s, :e, :e, 'Haircut', 'Anna', 100, 'KZT', 60, 'confirmed')"
    )
    db.execute(sql, row("BK-DIRECT01", 0))
    db.commit()
    with pytest.raises(IntegrityError):
        db.execute(sql, row("BK-DIRECT02", 30))
        db.commit()
    db.rollback()


def test_cancel_with_token_and_deadline(db, client, catalog, clean_state):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    ref, token = res.json()["appointment"]["reference"], res.json()["manage_token"]
    anon = TestClient(app)
    res = anon.post(
        f"/api/v1/bookings/{ref}/cancel", json={"reason": "Change of plans"}, headers={"X-Booking-Token": token}
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "cancelled"
    assert res.json()["cancelled_at"] is not None
    # Cancelled booking is preserved, and the slot is free again.
    assert db.query(Appointment).count() == 1
    again = client.post(
        "/api/v1/bookings",
        json=booking_payload(catalog["service"].id, at(future_day(), 10), res.json()["specialist_id"]),
    )
    assert again.status_code == 201
    # Second cancellation is an invalid transition.
    res = anon.post(f"/api/v1/bookings/{ref}/cancel", json={}, headers={"X-Booking-Token": token})
    assert res.status_code == 409
    kinds = sorted(m.subject.split(" ")[-1] for m in clean_state.sent)
    assert "cancelled" in kinds


def test_cancellation_deadline_enforced(db, client, catalog):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    ref, token = res.json()["appointment"]["reference"], res.json()["manage_token"]
    db.get(SalonSettings, 1).cancellation_deadline_hours = 24 * 30
    db.commit()
    res = TestClient(app).post(f"/api/v1/bookings/{ref}/cancel", json={}, headers={"X-Booking-Token": token})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "change_deadline_passed"
    assert "deadline" in res.json()["error"]["details"]


def test_customer_reschedule_conflict_and_success(client, catalog):
    sid, spec = catalog["service"].id, catalog["anna"].id
    day = future_day()
    mine = client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 10), spec)).json()
    client.post("/api/v1/bookings", json=booking_payload(sid, at(day, 12), spec))
    headers = {"X-Booking-Token": mine["manage_token"]}
    ref = mine["appointment"]["reference"]
    conflict = TestClient(app).post(
        f"/api/v1/bookings/{ref}/reschedule", json={"starts_at": iso(at(day, 12))}, headers=headers
    )
    assert conflict.status_code == 409
    # Moving within its own current slot is allowed (the appointment does not block itself).
    ok = TestClient(app).post(
        f"/api/v1/bookings/{ref}/reschedule", json={"starts_at": iso(at(day, 10, 30))}, headers=headers
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["starts_at"] == iso(at(day, 10, 30))
    other_spec = TestClient(app).post(
        f"/api/v1/bookings/{ref}/reschedule",
        json={"starts_at": iso(at(day, 15)), "specialist_id": str(catalog["bella"].id)},
        headers=headers,
    )
    assert other_spec.status_code == 403


def test_service_edit_preserves_history(db, client, catalog):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    service = db.get(Service, catalog["service"].id)
    service.price_minor = 9_999_900
    service.name = "Renamed"
    db.commit()
    token, ref = res.json()["manage_token"], res.json()["appointment"]["reference"]
    view = TestClient(app).get(f"/api/v1/bookings/{ref}", headers={"X-Booking-Token": token}).json()
    assert view["price_minor"] == 1_200_000
    assert view["service_name"] == "Haircut"


def test_service_with_bookings_cannot_be_deleted(db, client, catalog):
    client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    with pytest.raises(IntegrityError):
        db.execute(text("DELETE FROM services WHERE id = :id"), {"id": catalog["service"].id})
        db.commit()
    db.rollback()
