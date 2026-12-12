"""Unit tests for status transitions and the cancellation policy (no database required)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.errors import ConflictError, PermissionDeniedError
from app.domain.policy import change_deadline, ensure_customer_may_change
from app.domain.status import AppointmentStatus as S
from app.domain.status import Role, check_transition

NOW = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
PAST = NOW - timedelta(hours=1)
FUTURE = NOW + timedelta(days=2)


@pytest.mark.parametrize(
    ("current", "target", "role", "starts_at"),
    [
        (S.PENDING, S.CONFIRMED, Role.ADMIN, FUTURE),
        (S.PENDING, S.CONFIRMED, Role.SPECIALIST, FUTURE),
        (S.PENDING, S.CANCELLED, Role.CUSTOMER, FUTURE),
        (S.CONFIRMED, S.CANCELLED, Role.ADMIN, FUTURE),
        (S.CONFIRMED, S.COMPLETED, Role.SPECIALIST, PAST),
        (S.CONFIRMED, S.NO_SHOW, Role.ADMIN, PAST),
    ],
)
def test_allowed_transitions(current, target, role, starts_at):
    check_transition(current, target, role, now=NOW, starts_at=starts_at)


def test_cancelled_cannot_be_completed():
    with pytest.raises(ConflictError):
        check_transition(S.CANCELLED, S.COMPLETED, Role.ADMIN, now=NOW, starts_at=PAST)


def test_completed_cannot_be_cancelled():
    with pytest.raises(ConflictError):
        check_transition(S.COMPLETED, S.CANCELLED, Role.ADMIN, now=NOW, starts_at=PAST)
    with pytest.raises(ConflictError):
        check_transition(S.COMPLETED, S.CANCELLED, Role.CUSTOMER, now=NOW, starts_at=PAST)


def test_customer_cannot_complete():
    with pytest.raises(PermissionDeniedError):
        check_transition(S.CONFIRMED, S.COMPLETED, Role.CUSTOMER, now=NOW, starts_at=PAST)


def test_specialist_cannot_cancel():
    with pytest.raises(PermissionDeniedError):
        check_transition(S.CONFIRMED, S.CANCELLED, Role.SPECIALIST, now=NOW, starts_at=FUTURE)


def test_pending_cannot_jump_to_completed():
    with pytest.raises(ConflictError):
        check_transition(S.PENDING, S.COMPLETED, Role.ADMIN, now=NOW, starts_at=PAST)


def test_cannot_complete_before_start():
    with pytest.raises(ConflictError):
        check_transition(S.CONFIRMED, S.COMPLETED, Role.ADMIN, now=NOW, starts_at=FUTURE)


def test_deadline_computation():
    assert change_deadline(FUTURE, 24) == FUTURE - timedelta(hours=24)


def test_customer_change_before_deadline_ok():
    ensure_customer_may_change(FUTURE, 24, NOW)


def test_customer_change_after_deadline_rejected():
    with pytest.raises(ConflictError) as exc:
        ensure_customer_may_change(NOW + timedelta(hours=5), 24, NOW)
    assert exc.value.code == "change_deadline_passed"
