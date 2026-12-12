"""Administrator appointment management and dashboard overview."""

import uuid
from datetime import date, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import SessionLocal, get_db
from app.domain.errors import NotFoundError, ValidationFailed
from app.domain.status import OPEN_STATUSES, AppointmentStatus, Role
from app.models import Appointment, Notification, User
from app.notifications.service import safe_dispatch
from app.scheduling.engine import local_day_bounds
from app.schemas.booking import (
    AdminAppointmentCreate,
    AppointmentOut,
    PaymentUpdate,
    RescheduleRequest,
    StatusChange,
)
from app.schemas.common import Page
from app.schemas.salon import OverviewAppointment, OverviewOut
from app.services import booking as booking_service
from app.services.booking import Contact, appointment_view
from app.services.salon import get_salon_settings, local_today, salon_tz, utcnow

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])

STATUS_PATTERN = "^(pending|confirmed|completed|cancelled|no_show)$"


@router.get("/overview", response_model=OverviewOut)
def overview(db: Session = Depends(get_db)) -> OverviewOut:
    """Metrics for today and the current salon-local calendar month.

    * completed_visits / revenue: status = completed, starting within the month.
    * revenue_paid_minor counts only completed AND paid visits; cancelled, no-show and
      unpaid visits never count as revenue. Unpaid completed visits are reported separately.
    """
    settings = get_salon_settings(db)
    tz = salon_tz(settings)
    now = utcnow()
    today = local_today(settings, now)
    day_lo, day_hi = local_day_bounds(today, tz)
    month_first = today.replace(day=1)
    next_month = (month_first + timedelta(days=32)).replace(day=1)
    month_lo, _ = local_day_bounds(month_first, tz)
    month_hi, _ = local_day_bounds(next_month, tz)

    A = Appointment
    in_month = (A.starts_at >= month_lo) & (A.starts_at < month_hi)
    open_values = [s.value for s in OPEN_STATUSES]

    def count(*conds) -> int:
        return int(db.scalar(select(func.count()).select_from(A).where(*conds)) or 0)

    def total(*conds) -> int:
        return int(db.scalar(select(func.coalesce(func.sum(A.price_minor_snapshot), 0)).where(*conds)) or 0)

    upcoming_rows = db.scalars(
        select(A).where(A.starts_at >= now, A.status.in_(open_values)).order_by(A.starts_at).limit(8)
    ).all()
    return OverviewOut(
        timezone=settings.timezone,
        currency=settings.currency,
        period_label=month_first.strftime("%B %Y"),
        today_appointments=count(A.starts_at >= day_lo, A.starts_at < day_hi, A.status != "cancelled"),
        upcoming_appointments=count(A.starts_at >= now, A.status.in_(open_values)),
        completed_visits=count(in_month, A.status == "completed"),
        cancelled_appointments=count(in_month, A.status == "cancelled"),
        no_shows=count(in_month, A.status == "no_show"),
        revenue_paid_minor=total(in_month, A.status == "completed", A.is_paid.is_(True)),
        revenue_unpaid_completed_minor=total(in_month, A.status == "completed", A.is_paid.is_(False)),
        pending_confirmation=count(A.status == "pending", A.starts_at >= now),
        awaiting_outcome=count(A.status.in_(open_values), A.starts_at < now),
        failed_notifications=int(
            db.scalar(select(func.count()).select_from(Notification).where(Notification.status == "failed")) or 0
        ),
        next_appointments=[
            OverviewAppointment(
                id=a.id,
                reference=a.reference,
                starts_at=a.starts_at,
                service_name=a.service_name_snapshot,
                specialist_name=a.specialist_name_snapshot,
                contact_name=a.contact_name,
                status=a.status,
            )
            for a in upcoming_rows
        ],
    )


def _filtered(
    stmt,
    *,
    lo=None,
    hi=None,
    specialist_id: uuid.UUID | None = None,
    status_filter: str | None = None,
    q: str | None = None,
):
    if lo is not None:
        stmt = stmt.where(Appointment.starts_at >= lo)
    if hi is not None:
        stmt = stmt.where(Appointment.starts_at < hi)
    if specialist_id is not None:
        stmt = stmt.where(Appointment.specialist_id == specialist_id)
    if status_filter:
        stmt = stmt.where(Appointment.status == status_filter)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Appointment.reference.ilike(like),
                Appointment.contact_name.ilike(like),
                Appointment.contact_email.ilike(like),
                Appointment.contact_phone.ilike(like),
            )
        )
    return stmt


@router.get("/appointments", response_model=Page[AppointmentOut])
def list_appointments(
    date_from: date | None = Query(default=None, description="Salon-local date (inclusive)"),
    date_to: date | None = Query(default=None, description="Salon-local date (inclusive)"),
    specialist_id: uuid.UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status", pattern=STATUS_PATTERN),
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> Page[AppointmentOut]:
    settings = get_salon_settings(db)
    tz = salon_tz(settings)
    lo = local_day_bounds(date_from, tz)[0] if date_from else None
    hi = local_day_bounds(date_to, tz)[1] if date_to else None
    filters = {"lo": lo, "hi": hi, "specialist_id": specialist_id, "status_filter": status_filter, "q": q}
    total = db.scalar(_filtered(select(func.count()).select_from(Appointment), **filters)) or 0
    rows = db.scalars(
        _filtered(select(Appointment), **filters)
        .order_by(Appointment.starts_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    now = utcnow()
    return Page[AppointmentOut](
        items=[AppointmentOut(**appointment_view(a, settings, now)) for a in rows],
        total=int(total),
        page=page,
        page_size=page_size,
    )


@router.get("/calendar", response_model=list[AppointmentOut])
def calendar(
    start: date = Query(description="Salon-local first date"),
    end: date = Query(description="Salon-local last date (inclusive)"),
    specialist_id: uuid.UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status", pattern=STATUS_PATTERN),
    db: Session = Depends(get_db),
) -> list[AppointmentOut]:
    if end < start or (end - start).days > 42:
        raise ValidationFailed("The calendar range must be between 1 and 43 days.", code="invalid_range")
    settings = get_salon_settings(db)
    tz = salon_tz(settings)
    lo, _ = local_day_bounds(start, tz)
    _, hi = local_day_bounds(end, tz)
    rows = db.scalars(
        _filtered(select(Appointment), lo=lo, hi=hi, specialist_id=specialist_id, status_filter=status_filter)
        .order_by(Appointment.starts_at)
        .limit(2000)
    )
    now = utcnow()
    return [AppointmentOut(**appointment_view(a, settings, now)) for a in rows]


def _get(db: Session, appointment_id: uuid.UUID) -> Appointment:
    appt = db.get(Appointment, appointment_id)
    if appt is None:
        raise NotFoundError("Appointment not found.")
    return appt


@router.get("/appointments/{appointment_id}", response_model=AppointmentOut)
def get_appointment(appointment_id: uuid.UUID, db: Session = Depends(get_db)) -> AppointmentOut:
    return AppointmentOut(**appointment_view(_get(db, appointment_id), get_salon_settings(db)))


@router.post("/appointments", response_model=AppointmentOut, status_code=status.HTTP_201_CREATED)
def create_appointment(
    payload: AdminAppointmentCreate,
    background: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt, _token = booking_service.create_booking(
        db,
        service_id=payload.service_id,
        specialist_id=payload.specialist_id,
        starts_at=payload.starts_at,
        contact=Contact(payload.contact.name, str(payload.contact.email), payload.contact.phone),
        notes=payload.notes,
        actor=admin,
        source="admin",
        initial_status=AppointmentStatus(payload.status),
    )
    background.add_task(safe_dispatch, SessionLocal)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.post("/appointments/{appointment_id}/reschedule", response_model=AppointmentOut)
def reschedule_appointment(
    appointment_id: uuid.UUID,
    payload: RescheduleRequest,
    background: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = booking_service.reschedule(
        db,
        appointment_id,
        new_start=payload.starts_at,
        new_specialist_id=payload.specialist_id,
        actor=admin,
        as_role=Role.ADMIN,
    )
    background.add_task(safe_dispatch, SessionLocal)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.post("/appointments/{appointment_id}/status", response_model=AppointmentOut)
def change_status(
    appointment_id: uuid.UUID,
    payload: StatusChange,
    background: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = booking_service.change_status(
        db,
        appointment_id,
        target=AppointmentStatus(payload.status),
        actor=admin,
        reason=payload.reason,
        is_paid=payload.is_paid,
    )
    background.add_task(safe_dispatch, SessionLocal)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.post("/appointments/{appointment_id}/payment", response_model=AppointmentOut)
def update_payment(
    appointment_id: uuid.UUID,
    payload: PaymentUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = booking_service.set_payment(db, appointment_id, is_paid=payload.is_paid, actor=admin)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))
