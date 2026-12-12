"""Public booking endpoints (guest or signed-in customer) and customer self-service."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Path, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import optional_user, require_customer
from app.core.rate_limit import rate_limit
from app.db.session import SessionLocal, get_db
from app.domain.errors import NotFoundError
from app.domain.status import Role
from app.models import Appointment, User
from app.notifications.service import safe_dispatch
from app.schemas.booking import AppointmentOut, BookingCreate, BookingCreated, CancelRequest, RescheduleRequest
from app.services import booking as booking_service
from app.services.booking import Contact, appointment_view
from app.services.salon import get_salon_settings, utcnow

router = APIRouter(tags=["bookings"])

TOKEN_HEADER = "X-Booking-Token"  # noqa: S105 - header name, not a secret
Reference = Annotated[str, Path(max_length=16, pattern=r"^[A-Za-z0-9-]+$")]


@router.post(
    "/bookings",
    response_model=BookingCreated,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("booking-create", 10, 600))],
)
def create_booking(
    payload: BookingCreate,
    background: BackgroundTasks,
    user: User | None = Depends(optional_user),
    db: Session = Depends(get_db),
) -> BookingCreated:
    contact = (
        Contact(payload.contact.name, str(payload.contact.email), payload.contact.phone) if payload.contact else None
    )
    appt, token = booking_service.create_booking(
        db,
        service_id=payload.service_id,
        specialist_id=payload.specialist_id,
        starts_at=payload.starts_at,
        contact=contact,
        notes=payload.notes,
        actor=user,
    )
    background.add_task(safe_dispatch, SessionLocal)
    settings = get_salon_settings(db)
    return BookingCreated(
        appointment=AppointmentOut(**appointment_view(appt, settings)),
        manage_token=token,
        manage_url=booking_service.manage_url(appt.reference, token),
    )


def _resolve(db: Session, reference: str, token: str | None, user: User | None) -> Appointment:
    if token:
        return booking_service.get_by_token(db, reference, token)
    if user is not None and user.role == Role.CUSTOMER.value:
        return booking_service.get_for_owner(db, reference, user)
    raise NotFoundError("Booking not found or the link has expired.")


@router.get(
    "/bookings/{reference}",
    response_model=AppointmentOut,
    dependencies=[Depends(rate_limit("booking-lookup", 30, 60))],
)
def get_booking(
    reference: Reference,
    x_booking_token: str | None = Header(default=None, alias=TOKEN_HEADER, max_length=128),
    user: User | None = Depends(optional_user),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = _resolve(db, reference, x_booking_token, user)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.post(
    "/bookings/{reference}/cancel",
    response_model=AppointmentOut,
    dependencies=[Depends(rate_limit("booking-change", 10, 60))],
)
def cancel_booking(
    reference: Reference,
    payload: CancelRequest,
    background: BackgroundTasks,
    x_booking_token: str | None = Header(default=None, alias=TOKEN_HEADER, max_length=128),
    user: User | None = Depends(optional_user),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = _resolve(db, reference, x_booking_token, user)
    appt = booking_service.cancel_by_customer(db, appt.id, reason=payload.reason, actor=user)
    background.add_task(safe_dispatch, SessionLocal)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.post(
    "/bookings/{reference}/reschedule",
    response_model=AppointmentOut,
    dependencies=[Depends(rate_limit("booking-change", 10, 60))],
)
def reschedule_booking(
    reference: Reference,
    payload: RescheduleRequest,
    background: BackgroundTasks,
    x_booking_token: str | None = Header(default=None, alias=TOKEN_HEADER, max_length=128),
    user: User | None = Depends(optional_user),
    db: Session = Depends(get_db),
) -> AppointmentOut:
    appt = _resolve(db, reference, x_booking_token, user)
    appt = booking_service.reschedule(
        db,
        appt.id,
        new_start=payload.starts_at,
        new_specialist_id=payload.specialist_id,
        actor=user,
        as_role=Role.CUSTOMER,
    )
    background.add_task(safe_dispatch, SessionLocal)
    return AppointmentOut(**appointment_view(appt, get_salon_settings(db)))


@router.get("/me/appointments", response_model=list[AppointmentOut])
def my_appointments(
    scope: str = Query(default="all", pattern="^(all|upcoming|past)$"),
    user: User = Depends(require_customer),
    db: Session = Depends(get_db),
) -> list[AppointmentOut]:
    now = utcnow()
    stmt = select(Appointment).where(Appointment.customer_id == user.id)
    if scope == "upcoming":
        stmt = stmt.where(Appointment.starts_at >= now).order_by(Appointment.starts_at)
    elif scope == "past":
        stmt = stmt.where(Appointment.starts_at < now).order_by(Appointment.starts_at.desc())
    else:
        stmt = stmt.order_by(Appointment.starts_at.desc())
    settings = get_salon_settings(db)
    return [AppointmentOut(**appointment_view(a, settings, now)) for a in db.scalars(stmt.limit(200))]
