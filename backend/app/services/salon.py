from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BusinessHours, SalonClosure, SalonSettings


def get_salon_settings(db: Session) -> SalonSettings:
    settings = db.get(SalonSettings, 1)
    if settings is None:  # pragma: no cover - created by the initial migration
        raise RuntimeError("salon_settings row missing; run `alembic upgrade head`")
    return settings


def salon_tz(settings: SalonSettings) -> ZoneInfo:
    return ZoneInfo(settings.timezone)


def business_hours_by_weekday(db: Session) -> dict[int, BusinessHours]:
    return {bh.weekday: bh for bh in db.scalars(select(BusinessHours))}


def is_closure(db: Session, day: date) -> bool:
    return db.scalar(select(SalonClosure.id).where(SalonClosure.date == day)) is not None


def upcoming_closures(db: Session, from_day: date) -> list[date]:
    return list(db.scalars(select(SalonClosure.date).where(SalonClosure.date >= from_day).order_by(SalonClosure.date)))


def utcnow() -> datetime:
    return datetime.now(UTC)


def local_today(settings: SalonSettings, now: datetime | None = None) -> date:
    return (now or utcnow()).astimezone(salon_tz(settings)).date()
