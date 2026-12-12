"""Notification outbox: enqueue inside the business transaction, deliver afterwards.

* Rows are inserted in the same transaction as the booking change, so an email is queued
  if and only if the change is committed. A failing email provider can never roll back
  or block a booking.
* ``dedupe_key`` is unique, so the same event is never queued twice.
* Delivery (``dispatch_due``) locks rows with ``FOR UPDATE SKIP LOCKED``; several workers
  can run without sending the same row concurrently. Failed attempts are retried with
  exponential backoff up to ``NOTIFICATION_MAX_ATTEMPTS``, then marked ``failed``.
* A crash between a successful SMTP hand-off and the commit can still cause one duplicate
  (at-least-once delivery); the Message-ID header is derived from the dedupe key so
  receiving systems can de-duplicate.
"""

import logging
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.domain.status import OPEN_STATUSES
from app.models import Appointment, Notification, SalonSettings
from app.notifications.providers import OutgoingEmail, get_email_provider
from app.services.salon import get_salon_settings, salon_tz, utcnow

logger = logging.getLogger("app.notifications")

KINDS = ("booking_created", "booking_confirmed", "booking_cancelled", "booking_rescheduled", "reminder")


def _money(minor: int, currency: str) -> str:
    major, cents = divmod(minor, 100)
    text = f"{major:,}".replace(",", " ")
    return f"{text} {currency}" if cents == 0 else f"{text}.{cents:02d} {currency}"


def _when(appt: Appointment, settings: SalonSettings) -> str:
    local = appt.starts_at.astimezone(salon_tz(settings))
    return f"{local:%A, %d %B %Y at %H:%M} ({settings.timezone})"


def render(kind: str, appt: Appointment, settings: SalonSettings, manage_url: str | None) -> tuple[str, str]:
    salon = settings.salon_name
    when = _when(appt, settings)
    subjects = {
        "booking_created": f"{salon}: booking {appt.reference} received",
        "booking_confirmed": f"{salon}: booking {appt.reference} confirmed",
        "booking_cancelled": f"{salon}: booking {appt.reference} cancelled",
        "booking_rescheduled": f"{salon}: booking {appt.reference} rescheduled",
        "reminder": f"{salon}: reminder for your appointment {when}",
    }
    intro = {
        "booking_created": "Thank you for your booking. Here are the details:"
        if appt.status != "confirmed"
        else "Your booking is confirmed. Here are the details:",
        "booking_confirmed": "Good news: the salon has confirmed your appointment.",
        "booking_cancelled": "Your appointment has been cancelled.",
        "booking_rescheduled": "Your appointment has been moved to a new time.",
        "reminder": "A friendly reminder about your upcoming appointment.",
    }[kind]
    lines = [
        f"Hello {appt.contact_name},",
        "",
        intro,
        "",
        f"Reference:  {appt.reference}",
        f"Service:    {appt.service_name_snapshot} ({appt.duration_minutes_snapshot} min)",
        f"Specialist: {appt.specialist_name_snapshot}",
        f"When:       {when}",
        f"Price:      {_money(appt.price_minor_snapshot, appt.currency_snapshot)}",
        f"Status:     {appt.status}",
    ]
    if appt.status in OPEN_STATUSES:
        lines += [
            "",
            f"Free cancellation until {settings.cancellation_deadline_hours} hour(s) before the appointment.",
        ]
        if manage_url:
            lines += ["", f"View or manage your booking: {manage_url}"]
    lines += ["", f"{salon}", settings.address, settings.phone]
    return subjects[kind], "\n".join(line for line in lines if line is not None)


def enqueue(
    db: Session,
    appt: Appointment,
    kind: str,
    *,
    manage_url: str | None = None,
    settings: SalonSettings | None = None,
) -> bool:
    """Queue a notification; returns False if an identical one was already queued."""
    if kind not in KINDS:
        raise ValueError(f"unknown notification kind {kind}")
    settings = settings or get_salon_settings(db)
    if kind in ("booking_rescheduled", "reminder"):
        dedupe = f"{kind}:{appt.id}:{appt.starts_at.isoformat()}"
    else:
        dedupe = f"{kind}:{appt.id}"
    subject, body = render(kind, appt, settings, manage_url)
    stmt = (
        insert(Notification)
        .values(
            appointment_id=appt.id,
            kind=kind,
            dedupe_key=dedupe,
            recipient=appt.contact_email,
            subject=subject[:200],
            body=body,
        )
        .on_conflict_do_nothing(index_elements=["dedupe_key"])
    )
    result = db.execute(stmt)
    return bool(result.rowcount)


def _backoff(attempts: int) -> timedelta:
    return timedelta(minutes=min(2 ** (attempts - 1), 60))


def dispatch_due(session_factory: sessionmaker[Session], *, limit: int = 20, now: datetime | None = None) -> int:
    """Send due notifications. Returns the number of successfully sent emails."""
    settings = get_settings()
    provider = get_email_provider()
    sent = 0
    with session_factory() as db:
        now = now or utcnow()
        rows = db.scalars(
            select(Notification)
            .where(Notification.status == "pending", Notification.next_attempt_at <= now)
            .order_by(Notification.created_at)
            .limit(limit)
            .with_for_update(skip_locked=True)
        ).all()
        for row in rows:
            row.attempts += 1
            try:
                provider.send(OutgoingEmail(row.recipient, row.subject, row.body, row.dedupe_key))
            except Exception as exc:  # noqa: BLE001 - provider errors are recorded, never raised
                row.last_error = f"{type(exc).__name__}: {str(exc)[:400]}"
                if row.attempts >= settings.notification_max_attempts:
                    row.status = "failed"
                else:
                    row.next_attempt_at = now + _backoff(row.attempts)
                logger.warning("notification %s attempt %s failed: %s", row.id, row.attempts, type(exc).__name__)
            else:
                row.status = "sent"
                row.sent_at = now
                row.last_error = ""
                # The body may contain a management link; do not keep it after delivery.
                if "/manage/" in row.body:
                    row.body = "[body removed after delivery]"
                sent += 1
        db.commit()
    return sent


def safe_dispatch(session_factory: sessionmaker[Session]) -> None:
    """Background-task wrapper: never propagates errors to the request."""
    try:
        dispatch_due(session_factory)
    except Exception:
        logger.exception("notification dispatch failed")


def enqueue_reminders(db: Session, *, now: datetime | None = None) -> int:
    """Queue reminder emails for open appointments starting within the reminder window."""
    now = now or utcnow()
    horizon = now + timedelta(hours=get_settings().reminder_hours_before)
    settings = get_salon_settings(db)
    candidates = db.scalars(
        select(Appointment).where(
            Appointment.status.in_([s.value for s in OPEN_STATUSES]),
            Appointment.starts_at > now,
            Appointment.starts_at <= horizon,
            # Skip bookings made only moments before the window closes.
            Appointment.created_at < now - timedelta(minutes=30),
        )
    ).all()
    # dedupe_key includes the start time, so a rescheduled appointment gets a fresh reminder
    # while repeated polling never queues a second one for the same time.
    queued = sum(enqueue(db, appt, "reminder", settings=settings) for appt in candidates)
    db.commit()
    return queued
