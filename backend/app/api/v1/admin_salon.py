"""Administrator: business settings, opening hours, closures, customers, notifications, audit."""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import EmailStr
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import SessionLocal, get_db
from app.domain.errors import ConflictError, NotFoundError, ValidationFailed
from app.domain.status import OPEN_STATUSES
from app.models import Appointment, AuditEvent, BusinessHours, Notification, SalonClosure, User
from app.notifications.service import dispatch_due
from app.schemas.booking import AppointmentOut, ContactHistory, CustomerSummary
from app.schemas.common import Page
from app.schemas.salon import (
    AuditEventOut,
    BusinessHoursIn,
    BusinessHoursOut,
    ClosureIn,
    ClosureOut,
    NotificationOut,
    SalonSettingsOut,
    SalonSettingsUpdate,
)
from app.services import audit
from app.services.booking import appointment_view
from app.services.salon import get_salon_settings, local_today, utcnow

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("/settings", response_model=SalonSettingsOut)
def read_settings(db: Session = Depends(get_db)) -> SalonSettingsOut:
    return SalonSettingsOut.model_validate(get_salon_settings(db))


@router.put("/settings", response_model=SalonSettingsOut)
def update_settings(
    payload: SalonSettingsUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> SalonSettingsOut:
    settings = get_salon_settings(db)
    before = SalonSettingsOut.model_validate(settings).model_dump(mode="json")
    for key, value in payload.model_dump().items():
        setattr(settings, key, value)
    audit.record(
        db,
        actor=admin,
        action="settings.updated",
        entity_type="salon_settings",
        entity_id=1,
        details={"before": before, "after": payload.model_dump(mode="json")},
    )
    db.commit()
    return SalonSettingsOut.model_validate(settings)


@router.get("/business-hours", response_model=list[BusinessHoursOut])
def read_business_hours(db: Session = Depends(get_db)) -> list[BusinessHoursOut]:
    return [
        BusinessHoursOut.model_validate(b) for b in db.scalars(select(BusinessHours).order_by(BusinessHours.weekday))
    ]


@router.put("/business-hours", response_model=list[BusinessHoursOut])
def update_business_hours(
    payload: list[BusinessHoursIn], admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> list[BusinessHoursOut]:
    if sorted(item.weekday for item in payload) != list(range(7)):
        raise ValidationFailed("Provide exactly one entry for each weekday 0 (Mon) to 6 (Sun).")
    for item in payload:
        row = db.get(BusinessHours, item.weekday) or BusinessHours(weekday=item.weekday)
        row.is_closed, row.open_time, row.close_time = item.is_closed, item.open_time, item.close_time
        db.add(row)
    audit.record(
        db,
        actor=admin,
        action="business_hours.updated",
        entity_type="business_hours",
        entity_id="all",
        details={"hours": [i.model_dump(mode="json") for i in payload]},
    )
    db.commit()
    return read_business_hours(db)


@router.get("/closures", response_model=list[ClosureOut])
def list_closures(db: Session = Depends(get_db)) -> list[ClosureOut]:
    settings = get_salon_settings(db)
    rows = db.scalars(
        select(SalonClosure).where(SalonClosure.date >= local_today(settings)).order_by(SalonClosure.date)
    )
    return [ClosureOut.model_validate(r) for r in rows]


@router.post("/closures", response_model=ClosureOut, status_code=status.HTTP_201_CREATED)
def add_closure(payload: ClosureIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> ClosureOut:
    row = SalonClosure(date=payload.date, reason=payload.reason)
    db.add(row)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("This date is already marked as a closure.") from exc
    audit.record(
        db,
        actor=admin,
        action="closure.added",
        entity_type="salon_closure",
        entity_id=row.id,
        details={"date": payload.date.isoformat()},
    )
    db.commit()
    return ClosureOut.model_validate(row)


@router.delete("/closures/{closure_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_closure(
    closure_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> Response:
    row = db.get(SalonClosure, closure_id)
    if row is None:
        raise NotFoundError("Closure not found.")
    audit.record(
        db,
        actor=admin,
        action="closure.removed",
        entity_type="salon_closure",
        entity_id=row.id,
        details={"date": row.date.isoformat()},
    )
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- customers ----------------------------------------------------------------------
# Customers are derived from bookings (guests and registered customers alike), keyed by
# e-mail. Only contact details needed to serve the client are exposed; never credentials.


def _customer_query(q: str | None):
    email = func.lower(Appointment.contact_email)
    now = utcnow()
    open_values = [s.value for s in OPEN_STATUSES]
    stmt = select(
        email.label("email"),
        func.count().label("visits"),
        func.count().filter(Appointment.status == "completed").label("completed"),
        func.max(Appointment.starts_at).filter(Appointment.status == "completed").label("last_visit"),
        func.min(Appointment.starts_at)
        .filter(Appointment.starts_at >= now, Appointment.status.in_(open_values))
        .label("next_visit"),
        func.max(Appointment.created_at).label("latest"),
    )
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Appointment.contact_name.ilike(like),
                Appointment.contact_email.ilike(like),
                Appointment.contact_phone.ilike(like),
            )
        )
    return stmt.group_by(email)


def _latest_contacts(db: Session, emails: list[str]) -> dict[str, Appointment]:
    if not emails:
        return {}
    email = func.lower(Appointment.contact_email)
    rows = db.scalars(
        select(Appointment).where(email.in_(emails)).distinct(email).order_by(email, Appointment.created_at.desc())
    )
    return {r.contact_email.lower(): r for r in rows}


def _summaries(db: Session, rows) -> list[CustomerSummary]:
    emails = [r.email for r in rows]
    latest = _latest_contacts(db, emails)
    registered = (
        set(db.scalars(select(User.email).where(User.email.in_(emails), User.role == "customer"))) if emails else set()
    )
    return [
        CustomerSummary(
            email=r.email,
            name=latest[r.email].contact_name if r.email in latest else "",
            phone=latest[r.email].contact_phone if r.email in latest else "",
            is_registered=r.email in registered,
            visits=r.visits,
            completed_visits=r.completed,
            last_visit_at=r.last_visit,
            next_visit_at=r.next_visit,
        )
        for r in rows
    ]


@router.get("/customers", response_model=Page[CustomerSummary])
def list_customers(
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> Page[CustomerSummary]:
    base = _customer_query(q)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.execute(
        base.order_by(func.max(Appointment.created_at).desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return Page[CustomerSummary](items=_summaries(db, rows), total=int(total), page=page, page_size=page_size)


@router.get("/customers/history", response_model=ContactHistory)
def customer_history(email: EmailStr, db: Session = Depends(get_db)) -> ContactHistory:
    key = str(email).lower()
    rows = db.execute(_customer_query(None).having(func.lower(Appointment.contact_email) == key)).all()
    if not rows:
        raise NotFoundError("No bookings found for this customer.")
    settings = get_salon_settings(db)
    appts = db.scalars(
        select(Appointment)
        .where(func.lower(Appointment.contact_email) == key)
        .order_by(Appointment.starts_at.desc())
        .limit(200)
    )
    now = utcnow()
    return ContactHistory(
        customer=_summaries(db, rows)[0],
        appointments=[AppointmentOut(**appointment_view(a, settings, now)) for a in appts],
    )


# --- notifications & audit ----------------------------------------------------------


@router.get("/notifications", response_model=Page[NotificationOut])
def list_notifications(
    status_filter: str | None = Query(default=None, alias="status", pattern="^(pending|sent|failed)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> Page[NotificationOut]:
    stmt = select(Notification)
    if status_filter:
        stmt = stmt.where(Notification.status == status_filter)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).offset((page - 1) * page_size).limit(page_size))
    return Page[NotificationOut](
        items=[NotificationOut.model_validate(r) for r in rows], total=int(total), page=page, page_size=page_size
    )


@router.post("/notifications/{notification_id}/retry", response_model=NotificationOut)
def retry_notification(
    notification_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> NotificationOut:
    row = db.get(Notification, notification_id)
    if row is None:
        raise NotFoundError("Notification not found.")
    if row.status != "failed":
        raise ConflictError("Only failed notifications can be retried.")
    row.status, row.attempts, row.next_attempt_at = "pending", 0, utcnow()
    audit.record(db, actor=admin, action="notification.retried", entity_type="notification", entity_id=row.id)
    db.commit()
    dispatch_due(SessionLocal, limit=5)
    db.refresh(row)
    return NotificationOut.model_validate(row)


@router.get("/audit", response_model=Page[AuditEventOut])
def list_audit(
    entity_type: str | None = Query(default=None, max_length=40),
    entity_id: str | None = Query(default=None, max_length=64),
    since: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
) -> Page[AuditEventOut]:
    stmt = select(AuditEvent)
    if entity_type:
        stmt = stmt.where(AuditEvent.entity_type == entity_type)
    if entity_id:
        stmt = stmt.where(AuditEvent.entity_id == entity_id)
    if since:
        stmt = stmt.where(func.date(AuditEvent.occurred_at) >= since)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(AuditEvent.occurred_at.desc()).offset((page - 1) * page_size).limit(page_size))
    return Page[AuditEventOut](
        items=[AuditEventOut.model_validate(r) for r in rows], total=int(total), page=page, page_size=page_size
    )
