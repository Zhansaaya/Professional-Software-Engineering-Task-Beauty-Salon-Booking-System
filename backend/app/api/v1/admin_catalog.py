"""Administrator management of services, categories, specialists and their schedules.

Deletion rules: services and specialists referenced by appointments are never deleted
(FK ON DELETE RESTRICT); they are deactivated instead, which hides them from booking
while keeping history intact. Appointments keep name/price/duration snapshots, so
editing a service never rewrites past bookings.
"""

import uuid
from collections import defaultdict
from itertools import pairwise
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.deps import require_admin
from app.db.session import get_db
from app.domain.errors import ConflictError, NotFoundError, ValidationFailed
from app.domain.status import OPEN_STATUSES, Role
from app.models import (
    Appointment,
    RecurringBreak,
    Service,
    ServiceCategory,
    Specialist,
    TimeOff,
    User,
    WorkingHours,
)
from app.schemas.auth import Password
from app.schemas.catalog import (
    CategoryCreate,
    CategoryOut,
    ServiceOut,
    ServiceUpdate,
    ServiceWrite,
    SpecialistAdmin,
    SpecialistUpdate,
    SpecialistWrite,
    TimeOffOut,
    WeeklyInterval,
    WeeklyIntervalOut,
)
from app.schemas.common import Page
from app.schemas.salon import TimeOffIn
from app.services import audit
from app.services.auth import create_user
from app.services.salon import get_salon_settings

from .public import service_out, specialist_assignments

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


def _commit_or_conflict(db: Session, message: str) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(message) from exc


# --- categories ---------------------------------------------------------------------


@router.get("/service-categories", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    rows = db.scalars(select(ServiceCategory).order_by(ServiceCategory.sort_order, ServiceCategory.name))
    return [CategoryOut.model_validate(c) for c in rows]


@router.post("/service-categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> CategoryOut:
    category = ServiceCategory(**payload.model_dump())
    db.add(category)
    db.flush()
    audit.record(db, actor=admin, action="category.created", entity_type="service_category", entity_id=category.id)
    _commit_or_conflict(db, "A category with this slug already exists.")
    return CategoryOut.model_validate(category)


# --- services -----------------------------------------------------------------------


@router.get("/services", response_model=Page[ServiceOut])
def list_services(
    q: str | None = Query(default=None, max_length=100),
    active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
) -> Page[ServiceOut]:
    settings = get_salon_settings(db)
    stmt = select(Service)
    if q:
        stmt = stmt.where(or_(Service.name.ilike(f"%{q}%"), Service.slug.ilike(f"%{q}%")))
    if active is not None:
        stmt = stmt.where(Service.is_active.is_(active))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(Service.sort_order, Service.name).offset((page - 1) * page_size).limit(page_size))
    assignments = specialist_assignments(db, active_only=False)
    return Page[ServiceOut](
        items=[service_out(s, settings.currency, assignments.get(s.id, [])) for s in rows.unique()],
        total=int(total),
        page=page,
        page_size=page_size,
    )


def _check_category(db: Session, category_id: uuid.UUID | None) -> None:
    if category_id is not None and db.get(ServiceCategory, category_id) is None:
        raise ValidationFailed("Unknown category.", code="unknown_category")


@router.post("/services", response_model=ServiceOut, status_code=status.HTTP_201_CREATED)
def create_service(
    payload: ServiceWrite, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> ServiceOut:
    _check_category(db, payload.category_id)
    service = Service(**payload.model_dump())
    db.add(service)
    db.flush()
    audit.record(
        db,
        actor=admin,
        action="service.created",
        entity_type="service",
        entity_id=service.id,
        details=payload.model_dump(mode="json"),
    )
    _commit_or_conflict(db, "A service with this slug already exists.")
    return service_out(service, get_salon_settings(db).currency, [])


@router.patch("/services/{service_id}", response_model=ServiceOut)
def update_service(
    service_id: uuid.UUID, payload: ServiceUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> ServiceOut:
    service = db.get(Service, service_id)
    if service is None:
        raise NotFoundError("Service not found.")
    changes = payload.model_dump(exclude_unset=True)
    if "category_id" in changes:
        _check_category(db, changes["category_id"])
    for field in ("slug", "name", "price_minor", "duration_minutes", "buffer_minutes", "is_active", "sort_order"):
        if field in changes and changes[field] is None:
            raise ValidationFailed(f"{field} cannot be null.")
    before = {k: getattr(service, k) for k in changes}
    for key, value in changes.items():
        setattr(service, key, value)
    audit.record(
        db,
        actor=admin,
        action="service.updated",
        entity_type="service",
        entity_id=service.id,
        details={"before": {k: str(v) for k, v in before.items()}, "after": {k: str(v) for k, v in changes.items()}},
    )
    _commit_or_conflict(db, "A service with this slug already exists.")
    db.refresh(service)
    return service_out(
        service, get_salon_settings(db).currency, specialist_assignments(db, active_only=False).get(service.id, [])
    )


# --- specialists --------------------------------------------------------------------


def specialist_admin(spec: Specialist) -> SpecialistAdmin:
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
        account_email=spec.user.email if spec.user else None,
    )


def _get_specialist(db: Session, specialist_id: uuid.UUID) -> Specialist:
    spec = db.get(Specialist, specialist_id)
    if spec is None:
        raise NotFoundError("Specialist not found.")
    return spec


@router.get("/specialists", response_model=list[SpecialistAdmin])
def list_specialists(db: Session = Depends(get_db)) -> list[SpecialistAdmin]:
    rows = db.scalars(
        select(Specialist)
        .options(
            selectinload(Specialist.services),
            selectinload(Specialist.working_hours),
            selectinload(Specialist.breaks),
            selectinload(Specialist.user),
        )
        .order_by(Specialist.sort_order, Specialist.display_name)
    )
    return [specialist_admin(s) for s in rows]


@router.get("/specialists/{specialist_id}", response_model=SpecialistAdmin)
def get_specialist(specialist_id: uuid.UUID, db: Session = Depends(get_db)) -> SpecialistAdmin:
    return specialist_admin(_get_specialist(db, specialist_id))


@router.post("/specialists", response_model=SpecialistAdmin, status_code=status.HTTP_201_CREATED)
def create_specialist(
    payload: SpecialistWrite, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> SpecialistAdmin:
    spec = Specialist(**payload.model_dump())
    db.add(spec)
    db.flush()
    audit.record(db, actor=admin, action="specialist.created", entity_type="specialist", entity_id=spec.id)
    _commit_or_conflict(db, "A specialist with this slug already exists.")
    db.refresh(spec)
    return specialist_admin(spec)


@router.patch("/specialists/{specialist_id}", response_model=SpecialistAdmin)
def update_specialist(
    specialist_id: uuid.UUID,
    payload: SpecialistUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SpecialistAdmin:
    spec = _get_specialist(db, specialist_id)
    changes = payload.model_dump(exclude_unset=True)
    for key, value in changes.items():
        if value is None:
            raise ValidationFailed(f"{key} cannot be null.")
        setattr(spec, key, value)
    audit.record(
        db,
        actor=admin,
        action="specialist.updated",
        entity_type="specialist",
        entity_id=spec.id,
        details={k: str(v) for k, v in changes.items()},
    )
    _commit_or_conflict(db, "A specialist with this slug already exists.")
    db.refresh(spec)
    return specialist_admin(spec)


class ServiceAssignment(BaseModel):
    service_ids: list[uuid.UUID] = Field(max_length=200)


@router.put("/specialists/{specialist_id}/services", response_model=SpecialistAdmin)
def set_specialist_services(
    specialist_id: uuid.UUID,
    payload: ServiceAssignment,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SpecialistAdmin:
    spec = _get_specialist(db, specialist_id)
    ids = set(payload.service_ids)
    services = list(db.scalars(select(Service).where(Service.id.in_(ids)))) if ids else []
    if len(services) != len(ids):
        raise ValidationFailed("One or more services do not exist.", code="unknown_service")
    spec.services = services
    audit.record(
        db,
        actor=admin,
        action="specialist.services_set",
        entity_type="specialist",
        entity_id=spec.id,
        details={"service_ids": sorted(str(i) for i in ids)},
    )
    db.commit()
    db.refresh(spec)
    return specialist_admin(spec)


def validate_weekly(intervals: list[WeeklyInterval], label: str) -> None:
    by_day: dict[int, list[WeeklyInterval]] = defaultdict(list)
    for item in intervals:
        by_day[item.weekday].append(item)
    for weekday, items in by_day.items():
        items.sort(key=lambda i: i.start_time)
        for prev, cur in pairwise(items):
            if cur.start_time < prev.end_time:
                raise ValidationFailed(
                    f"Overlapping {label} on weekday {weekday}: "
                    f"{prev.start_time:%H:%M}-{prev.end_time:%H:%M} and {cur.start_time:%H:%M}-{cur.end_time:%H:%M}.",
                    code="overlapping_schedule",
                )


class WeeklySchedule(BaseModel):
    working_hours: list[WeeklyInterval] = Field(max_length=50)
    breaks: list[WeeklyInterval] = Field(default_factory=list, max_length=50)


@router.put("/specialists/{specialist_id}/schedule", response_model=SpecialistAdmin)
def set_schedule(
    specialist_id: uuid.UUID,
    payload: WeeklySchedule,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SpecialistAdmin:
    """Replace the weekly working hours and breaks. Existing bookings are not moved."""
    spec = db.scalars(select(Specialist).where(Specialist.id == specialist_id).with_for_update()).one_or_none()
    if spec is None:
        raise NotFoundError("Specialist not found.")
    validate_weekly(payload.working_hours, "working hours")
    validate_weekly(payload.breaks, "breaks")
    for brk in payload.breaks:
        inside = any(
            w.weekday == brk.weekday and w.start_time <= brk.start_time and brk.end_time <= w.end_time
            for w in payload.working_hours
        )
        if not inside:
            raise ValidationFailed(
                f"Break {brk.start_time:%H:%M}-{brk.end_time:%H:%M} on weekday {brk.weekday} is outside working hours.",
                code="break_outside_hours",
            )
    db.execute(delete(WorkingHours).where(WorkingHours.specialist_id == spec.id))
    db.execute(delete(RecurringBreak).where(RecurringBreak.specialist_id == spec.id))
    for w in payload.working_hours:
        db.add(WorkingHours(specialist_id=spec.id, **w.model_dump()))
    for b in payload.breaks:
        db.add(RecurringBreak(specialist_id=spec.id, **b.model_dump()))
    audit.record(
        db,
        actor=admin,
        action="specialist.schedule_set",
        entity_type="specialist",
        entity_id=spec.id,
        details=payload.model_dump(mode="json"),
    )
    _commit_or_conflict(db, "The schedule contains overlapping intervals.")
    db.expire(spec)
    return specialist_admin(_get_specialist(db, specialist_id))


@router.get("/specialists/{specialist_id}/time-off", response_model=list[TimeOffOut])
def list_time_off(specialist_id: uuid.UUID, db: Session = Depends(get_db)) -> list[TimeOffOut]:
    _get_specialist(db, specialist_id)
    rows = db.scalars(
        select(TimeOff).where(TimeOff.specialist_id == specialist_id).order_by(TimeOff.starts_at.desc()).limit(200)
    )
    return [TimeOffOut.model_validate(r) for r in rows]


@router.post("/specialists/{specialist_id}/time-off", response_model=TimeOffOut, status_code=status.HTTP_201_CREATED)
def add_time_off(
    specialist_id: uuid.UUID, payload: TimeOffIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> TimeOffOut:
    _get_specialist(db, specialist_id)
    clashes = db.scalars(
        select(Appointment.reference).where(
            Appointment.specialist_id == specialist_id,
            Appointment.status.in_([s.value for s in OPEN_STATUSES]),
            Appointment.starts_at < payload.ends_at,
            Appointment.blocked_until > payload.starts_at,
        )
    ).all()
    if clashes:
        raise ConflictError(
            "This period overlaps existing appointments. Reschedule or cancel them first.",
            code="time_off_conflicts",
            details={"references": list(clashes)},
        )
    row = TimeOff(specialist_id=specialist_id, **payload.model_dump())
    db.add(row)
    db.flush()
    audit.record(
        db,
        actor=admin,
        action="specialist.time_off_added",
        entity_type="specialist",
        entity_id=specialist_id,
        details=payload.model_dump(mode="json"),
    )
    db.commit()
    return TimeOffOut.model_validate(row)


@router.delete("/specialists/{specialist_id}/time-off/{time_off_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_time_off(
    specialist_id: uuid.UUID,
    time_off_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    row = db.get(TimeOff, time_off_id)
    if row is None or row.specialist_id != specialist_id:
        raise NotFoundError("Time off not found.")
    db.delete(row)
    audit.record(
        db,
        actor=admin,
        action="specialist.time_off_removed",
        entity_type="specialist",
        entity_id=specialist_id,
        details={"starts_at": row.starts_at.isoformat(), "ends_at": row.ends_at.isoformat()},
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class SpecialistAccountCreate(BaseModel):
    email: EmailStr
    password: Password
    full_name: Annotated[str, Field(min_length=1, max_length=120)] | None = None


@router.post(
    "/specialists/{specialist_id}/account", response_model=SpecialistAdmin, status_code=status.HTTP_201_CREATED
)
def create_specialist_account(
    specialist_id: uuid.UUID,
    payload: SpecialistAccountCreate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SpecialistAdmin:
    """Create a sign-in account (role: specialist) linked to this profile."""
    spec = _get_specialist(db, specialist_id)
    if spec.user_id is not None:
        raise ConflictError("This specialist already has an account.", code="account_exists")
    user = create_user(
        db,
        email=payload.email,
        password=payload.password,
        full_name=payload.full_name or spec.display_name,
        phone=None,
        role=Role.SPECIALIST,
    )
    spec.user_id = user.id
    audit.record(
        db,
        actor=admin,
        action="specialist.account_created",
        entity_type="specialist",
        entity_id=spec.id,
        details={"user_id": str(user.id)},
    )
    _commit_or_conflict(db, "An account with this email already exists.")
    db.refresh(spec)
    return specialist_admin(spec)
