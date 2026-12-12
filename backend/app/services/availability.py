"""Bridges the database and the pure slot engine."""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.errors import ValidationFailed
from app.domain.status import AppointmentStatus
from app.models import Appointment, SalonSettings, Service, Specialist, TimeOff, specialist_services
from app.scheduling.engine import LocalInterval, SlotQuery, UtcInterval, generate_slots, local_day_bounds
from app.services.salon import business_hours_by_weekday, is_closure, local_today, salon_tz, utcnow


@dataclass(frozen=True)
class ServiceTiming:
    """The parts of a service that matter for scheduling (also built from snapshots)."""

    id: uuid.UUID
    duration_minutes: int
    buffer_minutes: int


ServiceLike = Service | ServiceTiming


@dataclass(frozen=True)
class Slot:
    starts_at: datetime
    specialist_ids: list[uuid.UUID]


def eligible_specialists(db: Session, service: ServiceLike) -> list[Specialist]:
    stmt = (
        select(Specialist)
        .join(specialist_services, specialist_services.c.specialist_id == Specialist.id)
        .where(specialist_services.c.service_id == service.id, Specialist.is_active.is_(True))
        .order_by(Specialist.sort_order, Specialist.display_name)
    )
    return list(db.scalars(stmt))


def is_eligible(db: Session, specialist: Specialist, service: ServiceLike) -> bool:
    stmt = select(specialist_services.c.service_id).where(
        specialist_services.c.specialist_id == specialist.id,
        specialist_services.c.service_id == service.id,
    )
    return specialist.is_active and db.scalar(stmt) is not None


def validate_bookable_day(settings: SalonSettings, day: date, now: datetime) -> None:
    today = local_today(settings, now)
    if day < today:
        raise ValidationFailed("The selected date is in the past.", code="date_in_past")
    if day > today + timedelta(days=settings.max_booking_days_ahead):
        raise ValidationFailed(
            f"Bookings can be made at most {settings.max_booking_days_ahead} days in advance.",
            code="date_too_far",
        )


def specialist_slots(
    db: Session,
    settings: SalonSettings,
    service: ServiceLike,
    specialist: Specialist,
    day: date,
    *,
    now: datetime | None = None,
    exclude_appointment_id: uuid.UUID | None = None,
) -> list[datetime]:
    now = now or utcnow()
    tz = salon_tz(settings)
    if is_closure(db, day):
        return []
    bh = business_hours_by_weekday(db).get(day.weekday())
    if bh is None or bh.is_closed or bh.open_time is None or bh.close_time is None:
        return []
    weekday = day.weekday()
    working = [LocalInterval(w.start_time, w.end_time) for w in specialist.working_hours if w.weekday == weekday]
    if not working:
        return []
    breaks = [LocalInterval(b.start_time, b.end_time) for b in specialist.breaks if b.weekday == weekday]

    # Load every obstacle that may touch this local day (with a margin for buffers).
    day_start, day_end = local_day_bounds(day, tz)
    lo, hi = day_start - timedelta(hours=12), day_end + timedelta(hours=12)
    appt_stmt = select(Appointment.starts_at, Appointment.blocked_until).where(
        Appointment.specialist_id == specialist.id,
        Appointment.status != AppointmentStatus.CANCELLED.value,
        Appointment.starts_at < hi,
        Appointment.blocked_until > lo,
    )
    if exclude_appointment_id is not None:
        appt_stmt = appt_stmt.where(Appointment.id != exclude_appointment_id)
    busy = [UtcInterval(s, e) for s, e in db.execute(appt_stmt)]
    off_stmt = select(TimeOff.starts_at, TimeOff.ends_at).where(
        TimeOff.specialist_id == specialist.id, TimeOff.starts_at < hi, TimeOff.ends_at > lo
    )
    busy += [UtcInterval(s, e) for s, e in db.execute(off_stmt)]

    query = SlotQuery(
        day=day,
        tz=tz,
        duration=timedelta(minutes=service.duration_minutes),
        buffer=timedelta(minutes=service.buffer_minutes),
        step_minutes=settings.slot_interval_minutes,
        business_hours=LocalInterval(bh.open_time, bh.close_time),
        working_hours=working,
        breaks=breaks,
        busy=busy,
        earliest_start=now + timedelta(minutes=settings.min_booking_notice_minutes),
    )
    return generate_slots(query)


def slots_for_day(
    db: Session,
    settings: SalonSettings,
    service: Service,
    day: date,
    specialist: Specialist | None,
    *,
    now: datetime | None = None,
) -> list[Slot]:
    now = now or utcnow()
    validate_bookable_day(settings, day, now)
    candidates = [specialist] if specialist else eligible_specialists(db, service)
    by_start: dict[datetime, list[uuid.UUID]] = {}
    for spec in candidates:
        for start in specialist_slots(db, settings, service, spec, day, now=now):
            by_start.setdefault(start, []).append(spec.id)
    return [Slot(starts_at=s, specialist_ids=ids) for s, ids in sorted(by_start.items())]


def available_dates(
    db: Session,
    settings: SalonSettings,
    service: Service,
    specialist: Specialist | None,
    start_day: date,
    days: int,
    *,
    now: datetime | None = None,
) -> list[date]:
    now = now or utcnow()
    today = local_today(settings, now)
    last = today + timedelta(days=settings.max_booking_days_ahead)
    result: list[date] = []
    day = max(start_day, today)
    end = min(start_day + timedelta(days=days - 1), last)
    candidates = [specialist] if specialist else eligible_specialists(db, service)
    while day <= end:
        if any(specialist_slots(db, settings, service, spec, day, now=now) for spec in candidates):
            result.append(day)
        day += timedelta(days=1)
    return result


def is_start_available(
    db: Session,
    settings: SalonSettings,
    service: ServiceLike,
    specialist: Specialist,
    starts_at: datetime,
    *,
    now: datetime | None = None,
    exclude_appointment_id: uuid.UUID | None = None,
    enforce_notice: bool = True,
) -> bool:
    now = now or utcnow()
    day = starts_at.astimezone(salon_tz(settings)).date()
    effective_now = now if enforce_notice else starts_at - timedelta(minutes=settings.min_booking_notice_minutes)
    slots = specialist_slots(
        db, settings, service, specialist, day, now=effective_now, exclude_appointment_id=exclude_appointment_id
    )
    return starts_at in slots
