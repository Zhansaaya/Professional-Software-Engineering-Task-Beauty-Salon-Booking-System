"""Cancellation / rescheduling policy helpers (pure functions)."""

from datetime import datetime, timedelta

from app.domain.errors import ConflictError


def change_deadline(starts_at: datetime, deadline_hours: int) -> datetime:
    """Latest instant at which a customer may still cancel or reschedule."""
    return starts_at - timedelta(hours=deadline_hours)


def ensure_customer_may_change(starts_at: datetime, deadline_hours: int, now: datetime) -> None:
    deadline = change_deadline(starts_at, deadline_hours)
    if now > deadline:
        raise ConflictError(
            f"Online changes are possible until {deadline_hours} hour(s) before the appointment. "
            "Please contact the salon directly.",
            code="change_deadline_passed",
            details={"deadline": deadline.isoformat()},
        )
