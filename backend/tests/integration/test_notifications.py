from datetime import UTC, datetime, timedelta

from app.db.session import SessionLocal
from app.models import Appointment, Notification
from app.notifications.providers import InMemoryEmailProvider, set_provider_override
from app.notifications.service import dispatch_due, enqueue_reminders

from .conftest import at, booking_payload, future_day


def test_booking_queues_and_sends_email(db, client, catalog, clean_state):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    assert res.status_code == 201
    row = db.query(Notification).one()
    assert row.kind == "booking_created"
    assert row.status == "sent"  # dispatched by the background task
    assert row.body == "[body removed after delivery]"
    assert len(clean_state.sent) == 1
    assert "/manage/" in clean_state.sent[0].body


def test_booking_succeeds_when_email_provider_fails(db, client, catalog):
    set_provider_override(InMemoryEmailProvider(fail=True))
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    assert res.status_code == 201
    row = db.query(Notification).one()
    assert row.status == "pending"
    assert row.attempts == 1
    assert "ConnectionError" in row.last_error
    assert row.next_attempt_at > datetime.now(UTC)


def test_failed_after_max_attempts_and_no_duplicates(db, client, catalog, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "notification_max_attempts", 2)
    set_provider_override(InMemoryEmailProvider(fail=True))
    client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    later = datetime.now(UTC) + timedelta(hours=2)
    dispatch_due(SessionLocal, now=later)
    db.expire_all()
    row = db.query(Notification).one()
    assert row.status == "failed" and row.attempts == 2
    # nothing left to send
    assert dispatch_due(SessionLocal, now=later + timedelta(hours=2)) == 0


def test_reminders_are_queued_once(db, client, catalog, clean_state):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(2), 10)))
    appt = db.get(Appointment, res.json()["appointment"]["id"])
    appt.created_at = datetime.now(UTC) - timedelta(days=1)
    db.commit()
    reference_time = appt.starts_at - timedelta(hours=5)
    assert enqueue_reminders(db, now=reference_time) == 1
    assert enqueue_reminders(db, now=reference_time) == 0
    assert db.query(Notification).filter_by(kind="reminder").count() == 1


def test_status_change_notifications(db, admin_client, client, catalog, clean_state):
    res = client.post("/api/v1/bookings", json=booking_payload(catalog["service"].id, at(future_day(), 10)))
    aid = res.json()["appointment"]["id"]
    admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "confirmed"})
    admin_client.post(f"/api/v1/admin/appointments/{aid}/status", json={"status": "cancelled"})
    kinds = sorted(n.kind for n in db.query(Notification).all())
    assert kinds == ["booking_cancelled", "booking_confirmed", "booking_created"]
