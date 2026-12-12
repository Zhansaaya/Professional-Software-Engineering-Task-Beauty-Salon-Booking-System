"""Unauthenticated catalogue, salon information and availability endpoints."""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.rate_limit import rate_limit
from app.db.session import get_db
from app.domain.errors import NotFoundError, ValidationFailed
from app.models import Service, ServiceCategory, Specialist, specialist_services
from app.scheduling.engine import format_local
from app.schemas.catalog import (
    AvailableDatesResponse,
    CategoryOut,
    ServiceOut,
    SlotOut,
    SlotsResponse,
    SpecialistPublic,
    WeeklyIntervalOut,
)
from app.schemas.salon import BusinessHoursOut, SalonPublic
from app.services import availability
from app.services.salon import (
    business_hours_by_weekday,
    get_salon_settings,
    local_today,
    salon_tz,
    upcoming_closures,
)

router = APIRouter(tags=["public"])


def service_out(service: Service, currency: str, active_specialist_ids: list[uuid.UUID]) -> ServiceOut:
    return ServiceOut(
        id=service.id,
        slug=service.slug,
        name=service.name,
        description=service.description,
        category=CategoryOut.model_validate(service.category) if service.category else None,
        price_minor=service.price_minor,
        currency=currency,
        duration_minutes=service.duration_minutes,
        buffer_minutes=service.buffer_minutes,
        is_active=service.is_active,
        is_bookable=service.is_active and bool(active_specialist_ids),
        specialist_ids=active_specialist_ids,
    )


def specialist_assignments(db: Session, *, active_only: bool = True) -> dict[uuid.UUID, list[uuid.UUID]]:
    stmt = select(specialist_services.c.service_id, specialist_services.c.specialist_id).join(
        Specialist, Specialist.id == specialist_services.c.specialist_id
    )
    if active_only:
        stmt = stmt.where(Specialist.is_active.is_(True))
    result: dict[uuid.UUID, list[uuid.UUID]] = {}
    for service_id, specialist_id in db.execute(stmt):
        result.setdefault(service_id, []).append(specialist_id)
    return result


@router.get("/salon", response_model=SalonPublic)
def salon_info(db: Session = Depends(get_db)) -> SalonPublic:
    s = get_salon_settings(db)
    hours = business_hours_by_weekday(db)
    return SalonPublic(
        salon_name=s.salon_name,
        tagline=s.tagline,
        phone=s.phone,
        email=s.email,
        address=s.address,
        timezone=s.timezone,
        currency=s.currency,
        slot_interval_minutes=s.slot_interval_minutes,
        cancellation_deadline_hours=s.cancellation_deadline_hours,
        allow_guest_booking=s.allow_guest_booking,
        max_booking_days_ahead=s.max_booking_days_ahead,
        business_hours=[BusinessHoursOut.model_validate(hours[d]) for d in sorted(hours)],
        closures=upcoming_closures(db, local_today(s)),
    )


@router.get("/service-categories", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    rows = db.scalars(select(ServiceCategory).order_by(ServiceCategory.sort_order, ServiceCategory.name))
    return [CategoryOut.model_validate(c) for c in rows]


@router.get("/services", response_model=list[ServiceOut])
def list_services(
    category: str | None = Query(default=None, max_length=80, description="Category slug"),
    include_inactive: bool = Query(default=False, description="Also list services that are temporarily unavailable"),
    db: Session = Depends(get_db),
) -> list[ServiceOut]:
    settings = get_salon_settings(db)
    stmt = select(Service).order_by(Service.sort_order, Service.name)
    if not include_inactive:
        stmt = stmt.where(Service.is_active.is_(True))
    if category:
        stmt = stmt.join(ServiceCategory, Service.category_id == ServiceCategory.id).where(
            ServiceCategory.slug == category
        )
    assignments = specialist_assignments(db)
    return [service_out(s, settings.currency, assignments.get(s.id, [])) for s in db.scalars(stmt).unique()]


@router.get("/services/{service_id}", response_model=ServiceOut)
def get_service(service_id: uuid.UUID, db: Session = Depends(get_db)) -> ServiceOut:
    service = db.get(Service, service_id)
    if service is None:
        raise NotFoundError("Service not found.")
    settings = get_salon_settings(db)
    return service_out(service, settings.currency, specialist_assignments(db).get(service.id, []))


def specialist_public(spec: Specialist, service_ids: list[uuid.UUID]) -> SpecialistPublic:
    return SpecialistPublic(
        id=spec.id,
        slug=spec.slug,
        display_name=spec.display_name,
        title=spec.title,
        bio=spec.bio,
        service_ids=service_ids,
        working_hours=[WeeklyIntervalOut.model_validate(w) for w in spec.working_hours],
    )


@router.get("/specialists", response_model=list[SpecialistPublic])
def list_specialists(
    service_id: uuid.UUID | None = Query(default=None, description="Only specialists providing this service"),
    db: Session = Depends(get_db),
) -> list[SpecialistPublic]:
    stmt = (
        select(Specialist)
        .where(Specialist.is_active.is_(True))
        .options(selectinload(Specialist.working_hours), selectinload(Specialist.services))
        .order_by(Specialist.sort_order, Specialist.display_name)
    )
    result = []
    for spec in db.scalars(stmt):
        ids = [s.id for s in spec.services if s.is_active]
        if service_id is not None and service_id not in ids:
            continue
        result.append(specialist_public(spec, ids))
    return result


def _load_booking_target(
    db: Session, service_id: uuid.UUID, specialist_id: uuid.UUID | None
) -> tuple[Service, Specialist | None]:
    service = db.get(Service, service_id)
    if service is None or not service.is_active:
        raise NotFoundError("Service not found or not bookable.")
    specialist = None
    if specialist_id is not None:
        specialist = db.get(Specialist, specialist_id)
        if specialist is None or not availability.is_eligible(db, specialist, service):
            raise ValidationFailed(
                "This specialist does not provide the selected service.", code="specialist_not_eligible"
            )
    return service, specialist


@router.get(
    "/availability/slots",
    response_model=SlotsResponse,
    dependencies=[Depends(rate_limit("slots", 120, 60))],
)
def get_slots(
    service_id: uuid.UUID,
    day: date = Query(alias="date", description="Salon-local calendar date, YYYY-MM-DD"),
    specialist_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
) -> SlotsResponse:
    settings = get_salon_settings(db)
    service, specialist = _load_booking_target(db, service_id, specialist_id)
    tz = salon_tz(settings)
    slots = availability.slots_for_day(db, settings, service, day, specialist)
    return SlotsResponse(
        date=day,
        timezone=settings.timezone,
        service_id=service.id,
        duration_minutes=service.duration_minutes,
        slots=[
            SlotOut(starts_at=s.starts_at, local_time=format_local(s.starts_at, tz), specialist_ids=s.specialist_ids)
            for s in slots
        ],
    )


@router.get(
    "/availability/dates",
    response_model=AvailableDatesResponse,
    dependencies=[Depends(rate_limit("dates", 60, 60))],
)
def get_available_dates(
    service_id: uuid.UUID,
    start: date | None = Query(default=None, description="First salon-local date (default: today)"),
    days: int = Query(default=31, ge=1, le=62),
    specialist_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
) -> AvailableDatesResponse:
    settings = get_salon_settings(db)
    service, specialist = _load_booking_target(db, service_id, specialist_id)
    first = start or local_today(settings)
    dates = availability.available_dates(db, settings, service, specialist, first, days)
    return AvailableDatesResponse(timezone=settings.timezone, dates=dates)
