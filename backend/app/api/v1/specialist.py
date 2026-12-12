"""Specialist self-service: own profile, schedule and permitted status updates only."""

import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import current_specialist, require_specialist
from app.db.session import get_db
from app.domain.errors import NotFoundError, ValidationFailed
from app.domain.status import AppointmentStatus
from app.models import Appointment, Specialist, TimeOff, User
from app.scheduling.engine import local_day_bounds
from app.schemas.booking import AppointmentOut, StatusChange
from app.schemas.catalog import SpecialistAdmin, TimeOffOut, WeeklyIntervalOut
from app.services import booking as booking_service
from app.services.booking import appointment_view
from app.services.salon import get_salon_settings, local_today, salon_tz, utcnow

router = APIRouter(prefix="/specialist", tags=["specialist"])


@router.get("/me", response_model=SpecialistAdmin)
def my_profile(
    spec: Specialist = Depends(current_specialist), user: User = Depends(require_specialist)
) -> SpecialistAdmin:
    return SpecialistAdmin(
        id=spec.id,
        slug=spec.slug,
        display_name=spec.display_name,
        title=spec.title,
        bio=spec.bio,
        service_ids=[s.id for s in spec.services],
        working_hours=[WeeklyIntervalOut.model_validate(w) for w in spec.working_hours],
        breaks=[WeeklyIntervalOut.model_validate(b) for b in spec.breaks],
        is_active=spec.is_active,
        sort_order=spec.sort_order,
        account_email=user.email,
    )


@router.get("/time-off", response_model=list[TimeOffOut])
def my_time_off(spec: Specialist = Depends(current_specialist), db: Session = Depends(get_db)) -> list[TimeOffOut]:
    rows = db.scalars(
        select(TimeOff)
        .where(TimeOff.specialist_id == spec.id, TimeOff.ends_at >= utcnow() - timedelta(days=1))
        .order_by(TimeOff.starts_at)
    )
    return [TimeOffOut.model_validate(r) for r in rows]


@router.get("/appointments", response_model=list[AppointmentOut])
def my_appointments(
    start: date | None = Query(default=None, description="Salon-local first date (default today)"),
    days: int = Query(default=14, ge=1, le=62),
    spec: Specialist = Depends(current_specialist),
    db: Session = Depends(get_db),
) -> list[AppointmentOut]:
    settings = get_salon_settings(db)
    tz = salon_tz(settings)
    first = start or local_today(settings)
    lo, _ = local_day_bounds(first, tz)
    _, hi = local_day_bounds(first + timedelta(days=days - 1), tz)
    rows = db.scalars(
        select(Appointment)
        .where(Appointment.specialist_id == spec.id, Appointment.starts_at >= lo, Appointment.starts_at < hi)
        .order_by(Appointment.starts_at)
    )
    return [AppointmentOut(**appointment_view(a, settings)) for a in rows]


@router.post("/appointments/{appointment_id}/status", response_model=AppointmentOut)
def update_status(
    appointment_id: uuid.UUID,
    payload: StatusChange,
    spec: Specialist = Depends(current_specialist),
    user: User = Depends(require_specialist),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    if payload.is_paid is not None:
        raise ValidationFailed("Specialists cannot record payments.", code="payment_not_permitted")
    exists = db.scalar(
        select(Appointment.id).where(Appointment.id == appointment_id, Appointment.specialist_id == spec.id)
    )
    if exists is None:
        raise NotFoundError("Appointment not found.")
    appt = booking_service.change_status(
        db,
        appointment_id,
        target=AppointmentStatus(payload.status),
        actor=user,
        reason=payload.reason,
        specialist_scope=spec.id,
    )
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))
