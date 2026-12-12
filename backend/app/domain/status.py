"""Appointment lifecycle: statuses, permitted transitions and who may perform them.

    pending ──► confirmed ──► completed
       │            │  └────► no_show
       └──► cancelled ◄┘

* completed, cancelled and no_show are terminal.
* completed / no_show can only be recorded once the appointment start time has passed.
* customers may only cancel (subject to the cancellation deadline, see ``policy.py``);
* specialists may confirm, complete and mark no-show on their own appointments;
* administrators may perform every permitted transition.
"""

from datetime import datetime
from enum import StrEnum

from app.domain.errors import ConflictError, PermissionDeniedError


class AppointmentStatus(StrEnum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    NO_SHOW = "no_show"


class Role(StrEnum):
    CUSTOMER = "customer"
    SPECIALIST = "specialist"
    ADMIN = "admin"


S = AppointmentStatus

TRANSITIONS: dict[AppointmentStatus, frozenset[AppointmentStatus]] = {
    S.PENDING: frozenset({S.CONFIRMED, S.CANCELLED}),
    S.CONFIRMED: frozenset({S.COMPLETED, S.CANCELLED, S.NO_SHOW}),
    S.COMPLETED: frozenset(),
    S.CANCELLED: frozenset(),
    S.NO_SHOW: frozenset(),
}

ROLE_TARGETS: dict[Role, frozenset[AppointmentStatus]] = {
    Role.ADMIN: frozenset({S.CONFIRMED, S.COMPLETED, S.CANCELLED, S.NO_SHOW}),
    Role.SPECIALIST: frozenset({S.CONFIRMED, S.COMPLETED, S.NO_SHOW}),
    Role.CUSTOMER: frozenset({S.CANCELLED}),
}

# Statuses that occupy the specialist's time (mirrors the DB exclusion constraint).
BLOCKING_STATUSES: frozenset[AppointmentStatus] = frozenset({S.PENDING, S.CONFIRMED, S.COMPLETED, S.NO_SHOW})
# Statuses that may still be rescheduled or cancelled.
OPEN_STATUSES: frozenset[AppointmentStatus] = frozenset({S.PENDING, S.CONFIRMED})


def check_transition(
    current: AppointmentStatus,
    target: AppointmentStatus,
    role: Role,
    *,
    now: datetime,
    starts_at: datetime,
) -> None:
    """Raise if ``role`` may not move an appointment from ``current`` to ``target``."""
    if target not in ROLE_TARGETS[role]:
        raise PermissionDeniedError(
            f"A {role.value} cannot set an appointment to '{target.value}'.",
            code="transition_not_permitted",
        )
    if target not in TRANSITIONS[current]:
        raise ConflictError(
            f"An appointment that is '{current.value}' cannot become '{target.value}'.",
            code="invalid_status_transition",
        )
    if target in (S.COMPLETED, S.NO_SHOW) and now < starts_at:
        raise ConflictError(
            "An appointment can only be completed or marked as no-show after it has started.",
            code="appointment_not_started",
        )
