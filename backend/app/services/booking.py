"""Booking creation, retrieval, cancellation, rescheduling and status changes.

Concurrency design (defence in depth):
1. Availability is recomputed on the server from trusted data for every create/reschedule.
2. The chosen specialist row is locked with ``SELECT ... FOR UPDATE`` so competing
   bookings for one specialist are serialised; the loser re-reads committed bookings
   (READ COMMITTED takes a fresh snapshot per statement) and gets a clean 409.
3. The PostgreSQL exclusion constraint ``ex_appointments_no_overlap`` is the final
   guarantee: even code paths that bypass this module cannot store overlapping
   non-cancelled appointments.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_token, new_booking_reference, new_token, tokens_equal
from app.domain.errors import (
    AuthenticationError,
    NotFoundError,
    PermissionDeniedError,
    SlotUnavailableError,
    ValidationFailed,
)
from app.domain.policy import change_deadline, ensure_customer_may_change
from app.domain.status import OPEN_STATUSES, AppointmentStatus, Role, check_transition
from app.models import Appointment, SalonSettings, Service, Specialist, User
from app.notifications import service as notifications
from app.services import audit
from app.services.availability import ServiceTiming, eligible_specialists, is_eligible, is_start_available
from app.services.salon import get_salon_settings, salon_tz, utcnow

EXCLUSION_VIOLATION = "23P01"


@dataclass(frozen=True)
class Contact:
    name: str
    email: str
    phone: str


def appointment_view(appt: Appointment, settings: SalonSettings, now: datetime | None = None) -> dict:
    now = now or utcnow()
    deadline = change_deadline(appt.starts_at, settings.cancellation_deadline_hours)
    return {
        "id": appt.id,
        "reference": appt.reference,
        "status": appt.status,
        "service_id": appt.service_id,
        "service_name": appt.service_name_snapshot,
        "specialist_id": appt.specialist_id,
        "specialist_name": appt.specialist_name_snapshot,
        "starts_at": appt.starts_at,
        "ends_at": appt.ends_at,
        "duration_minutes": appt.duration_minutes_snapshot,
        "price_minor": appt.price_minor_snapshot,
        "currency": appt.currency_snapshot,
        "timezone": settings.timezone,
        "notes": appt.notes,
        "contact_name": appt.contact_name,
        "contact_email": appt.contact_email,
        "contact_phone": appt.contact_phone,
        "is_paid": appt.is_paid,
        "cancelled_at": appt.cancelled_at,
        "cancellation_reason": appt.cancellation_reason,
        "change_deadline": deadline,
        "can_change": appt.status in OPEN_STATUSES and now <= deadline,
        "created_at": appt.created_at,
    }


def manage_url(reference: str, token: str) -> str:
    return f"{get_settings().frontend_url.rstrip('/')}/manage/{reference}#token={token}"


def _lock_specialist(db: Session, specialist_id: uuid.UUID) -> Specialist | None:
    return db.scalars(select(Specialist).where(Specialist.id == specialist_id).with_for_update()).one_or_none()


def _lock_appointment(db: Session, appointment_id: uuid.UUID) -> Appointment:
    appt = db.scalars(select(Appointment).where(Appointment.id == appointment_id).with_for_update()).one_or_none()
    if appt is None:
        raise NotFoundError("Appointment not found.")
    return appt


def _unique_reference(db: Session) -> str:
    for _ in range(10):
        ref = new_booking_reference()
        if db.scalar(select(Appointment.id).where(Appointment.reference == ref)) is None:
            return ref
    raise RuntimeError("could not allocate a booking reference")  # pragma: no cover


def _flush_or_conflict(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "sqlstate", None) == EXCLUSION_VIOLATION:
            raise SlotUnavailableError() from exc
        raise


def _choose_specialist(
    db: Session,
    settings: SalonSettings,
    service: ServiceTiming | Service,
    requested_id: uuid.UUID | None,
    starts_at: datetime,
    *,
    now: datetime,
    enforce_notice: bool,
    exclude_appointment_id: uuid.UUID | None = None,
) -> Specialist:
    if requested_id is not None:
        spec = db.get(Specialist, requested_id)
        if spec is None or not spec.is_active:
            raise ValidationFailed("The selected specialist is not available.", code="specialist_unavailable")
        if not is_eligible(db, spec, service):
            raise ValidationFailed(
                "The selected specialist does not provide this service.", code="specialist_not_eligible"
            )
        candidates = [spec]
    else:
        candidates = eligible_specialists(db, service)
        if not candidates:
            raise ValidationFailed("No specialist currently provides this service.", code="no_specialist")

    for spec in candidates:
        kwargs = {"now": now, "exclude_appointment_id": exclude_appointment_id, "enforce_notice": enforce_notice}
        if not is_start_available(db, settings, service, spec, starts_at, **kwargs):
            continue
        locked = _lock_specialist(db, spec.id)
        if locked is None:
            continue
        db.refresh(locked)
        # Re-check under the lock: a competing transaction may have committed meanwhile.
        if is_start_available(db, settings, service, locked, starts_at, **kwargs):
            return locked
    raise SlotUnavailableError()


def create_booking(
    db: Session,
    *,
    service_id: uuid.UUID,
    specialist_id: uuid.UUID | None,
    starts_at: datetime,
    contact: Contact | None,
    notes: str,
    actor: User | None,
    source: str = "online",
    initial_status: AppointmentStatus | None = None,
    now: datetime | None = None,
) -> tuple[Appointment, str]:
    now = now or utcnow()
    settings = get_salon_settings(db)
    is_admin = actor is not None and actor.role == Role.ADMIN.value

    if actor is None and not settings.allow_guest_booking:
        raise AuthenticationError("Please sign in to book an appointment.", code="guest_booking_disabled")
    if contact is None:
        if actor is None or actor.role != Role.CUSTOMER.value:
            raise ValidationFailed("Contact details are required.", code="contact_required")
        contact = Contact(actor.full_name, actor.email, actor.phone or "")

    service = db.get(Service, service_id)
    if service is None or not service.is_active:
        raise ValidationFailed("This service is not available for booking.", code="service_unavailable")
    if starts_at <= now:
        raise ValidationFailed("The appointment must be in the future.", code="start_in_past")

    specialist = _choose_specialist(
        db, settings, service, specialist_id, starts_at, now=now, enforce_notice=not is_admin
    )

    if initial_status is None:
        initial_status = AppointmentStatus.CONFIRMED if settings.auto_confirm_bookings else AppointmentStatus.PENDING

    token = new_token()
    duration = timedelta(minutes=service.duration_minutes)
    ends_at = starts_at + duration
    appt = Appointment(
        id=uuid.uuid4(),
        reference=_unique_reference(db),
        customer_id=actor.id if actor is not None and actor.role == Role.CUSTOMER.value else None,
        contact_name=contact.name,
        contact_email=contact.email.lower(),
        contact_phone=contact.phone,
        service_id=service.id,
        specialist_id=specialist.id,
        starts_at=starts_at,
        ends_at=ends_at,
        blocked_until=ends_at + timedelta(minutes=service.buffer_minutes),
        service_name_snapshot=service.name,
        specialist_name_snapshot=specialist.display_name,
        price_minor_snapshot=service.price_minor,
        currency_snapshot=settings.currency,
        duration_minutes_snapshot=service.duration_minutes,
        buffer_minutes_snapshot=service.buffer_minutes,
        status=initial_status.value,
        notes=notes.strip(),
        source=source,
        manage_token_hash=hash_token(token),
        manage_token_expires_at=ends_at + timedelta(days=get_settings().manage_token_grace_days),
    )
    db.add(appt)
    _flush_or_conflict(db)
    notifications.enqueue(db, appt, "booking_created", manage_url=manage_url(appt.reference, token), settings=settings)
    audit.record(
        db,
        actor=actor,
        action="appointment.created",
        entity_type="appointment",
        entity_id=appt.id,
        details={"reference": appt.reference, "starts_at": starts_at.isoformat(), "source": source},
    )
    db.commit()
    return appt, token


def get_by_token(db: Session, reference: str, token: str, *, now: datetime | None = None) -> Appointment:
    """Uniform 404 for unknown reference, wrong token or expired token (no enumeration)."""
    now = now or utcnow()
    appt = db.scalars(select(Appointment).where(Appointment.reference == reference.upper())).one_or_none()
    not_found = NotFoundError("Booking not found or the link has expired.")
    if appt is None or appt.manage_token_hash is None or not token:
        hash_token(token or "x")  # keep timing similar
        raise not_found
    if not tokens_equal(appt.manage_token_hash, hash_token(token)):
        raise not_found
    if appt.manage_token_expires_at is None or appt.manage_token_expires_at < now:
        raise not_found
    return appt


def get_for_owner(db: Session, reference: str, user: User) -> Appointment:
    appt = db.scalars(
        select(Appointment).where(Appointment.reference == reference.upper(), Appointment.customer_id == user.id)
    ).one_or_none()
    if appt is None:
        raise NotFoundError("Booking not found or the link has expired.")
    return appt


def cancel_by_customer(
    db: Session, appt_id: uuid.UUID, *, reason: str, actor: User | None, now: datetime | None = None
) -> Appointment:
    now = now or utcnow()
    settings = get_salon_settings(db)
    appt = _lock_appointment(db, appt_id)
    check_transition(
        AppointmentStatus(appt.status), AppointmentStatus.CANCELLED, Role.CUSTOMER, now=now, starts_at=appt.starts_at
    )
    ensure_customer_may_change(appt.starts_at, settings.cancellation_deadline_hours, now)
    _apply_cancel(appt, actor, reason, now)
    notifications.enqueue(db, appt, "booking_cancelled", settings=settings)
    audit.record(
        db,
        actor=actor,
        action="appointment.cancelled_by_customer",
        entity_type="appointment",
        entity_id=appt.id,
        details={"reason": reason[:300]},
    )
    db.commit()
    return appt


def _apply_cancel(appt: Appointment, actor: User | None, reason: str, now: datetime) -> None:
    appt.status = AppointmentStatus.CANCELLED.value
    appt.cancelled_at = now
    appt.cancelled_by_id = actor.id if actor else None
    appt.cancellation_reason = reason.strip()[:300]
    appt.is_paid = False


def reschedule(
    db: Session,
    appt_id: uuid.UUID,
    *,
    new_start: datetime,
    new_specialist_id: uuid.UUID | None,
    actor: User | None,
    as_role: Role,
    now: datetime | None = None,
) -> Appointment:
    now = now or utcnow()
    settings = get_salon_settings(db)
    appt = _lock_appointment(db, appt_id)
    if appt.status not in {s.value for s in OPEN_STATUSES}:
        raise ValidationFailed("Only pending or confirmed appointments can be rescheduled.", code="not_reschedulable")
    if as_role == Role.CUSTOMER:
        ensure_customer_may_change(appt.starts_at, settings.cancellation_deadline_hours, now)
        if new_specialist_id is not None and new_specialist_id != appt.specialist_id:
            raise PermissionDeniedError("Please contact the salon to change the specialist.")
        new_specialist_id = appt.specialist_id
    elif as_role != Role.ADMIN:
        raise PermissionDeniedError("Not allowed to reschedule appointments.")
    if new_start <= now:
        raise ValidationFailed("The appointment must be in the future.", code="start_in_past")

    service = db.get(Service, appt.service_id)
    if service is None:  # pragma: no cover - RESTRICT FK
        raise NotFoundError("Service not found.")
    # Rescheduling keeps the originally booked duration and buffer (snapshot values).
    timing = ServiceTiming(
        id=service.id, duration_minutes=appt.duration_minutes_snapshot, buffer_minutes=appt.buffer_minutes_snapshot
    )
    specialist = _choose_specialist(
        db,
        settings,
        timing,
        new_specialist_id or appt.specialist_id,
        new_start,
        now=now,
        enforce_notice=as_role != Role.ADMIN,
        exclude_appointment_id=appt.id,
    )
    old = {"starts_at": appt.starts_at.isoformat(), "specialist_id": str(appt.specialist_id)}
    duration = timedelta(minutes=appt.duration_minutes_snapshot)
    appt.starts_at = new_start
    appt.ends_at = new_start + duration
    appt.blocked_until = appt.ends_at + timedelta(minutes=appt.buffer_minutes_snapshot)
    appt.specialist_id = specialist.id
    appt.specialist_name_snapshot = specialist.display_name
    if appt.manage_token_hash is not None:
        appt.manage_token_expires_at = appt.ends_at + timedelta(days=get_settings().manage_token_grace_days)
    _flush_or_conflict(db)
    notifications.enqueue(db, appt, "booking_rescheduled", settings=settings)
    audit.record(
        db,
        actor=actor,
        action="appointment.rescheduled",
        entity_type="appointment",
        entity_id=appt.id,
        details={"from": old, "to": {"starts_at": new_start.isoformat(), "specialist_id": str(specialist.id)}},
    )
    db.commit()
    return appt


def change_status(
    db: Session,
    appt_id: uuid.UUID,
    *,
    target: AppointmentStatus,
    actor: User,
    reason: str = "",
    is_paid: bool | None = None,
    specialist_scope: uuid.UUID | None = None,
    now: datetime | None = None,
) -> Appointment:
    now = now or utcnow()
    settings = get_salon_settings(db)
    appt = _lock_appointment(db, appt_id)
    role = Role(actor.role)
    if role == Role.SPECIALIST and (specialist_scope is None or appt.specialist_id != specialist_scope):
        raise NotFoundError("Appointment not found.")
    if role == Role.CUSTOMER:
        raise PermissionDeniedError("Customers cannot change appointment status here.")
    previous = appt.status
    check_transition(AppointmentStatus(appt.status), target, role, now=now, starts_at=appt.starts_at)
    if target == AppointmentStatus.CANCELLED:
        _apply_cancel(appt, actor, reason, now)
    else:
        appt.status = target.value
    if target == AppointmentStatus.COMPLETED and is_paid is not None and role == Role.ADMIN:
        appt.is_paid = is_paid
    _flush_or_conflict(db)
    if target == AppointmentStatus.CONFIRMED:
        notifications.enqueue(db, appt, "booking_confirmed", settings=settings)
    elif target == AppointmentStatus.CANCELLED:
        notifications.enqueue(db, appt, "booking_cancelled", settings=settings)
    audit.record(
        db,
        actor=actor,
        action="appointment.status_changed",
        entity_type="appointment",
        entity_id=appt.id,
        details={"from": previous, "to": target.value, "reason": reason[:300]},
    )
    db.commit()
    return appt


def set_payment(db: Session, appt_id: uuid.UUID, *, is_paid: bool, actor: User) -> Appointment:
    appt = _lock_appointment(db, appt_id)
    if appt.status != AppointmentStatus.COMPLETED.value:
        raise ValidationFailed("Only completed visits can be marked as paid.", code="not_completed")
    appt.is_paid = is_paid
    audit.record(
        db,
        actor=actor,
        action="appointment.payment_updated",
        entity_type="appointment",
        entity_id=appt.id,
        details={"is_paid": is_paid},
    )
    db.commit()
    return appt


def local_date_of(appt: Appointment, settings: SalonSettings) -> str:
    return appt.starts_at.astimezone(salon_tz(settings)).date().isoformat()
