import uuid
from datetime import date, datetime, time

from sqlalchemy import Boolean, Date, DateTime, Integer, SmallInteger, String, Time, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class SalonSettings(Base):
    """Singleton row (id = 1) created by the initial migration."""

    __tablename__ = "salon_settings"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    salon_name: Mapped[str] = mapped_column(String(120), nullable=False)
    tagline: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(254), nullable=False, default="")
    address: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    timezone: Mapped[str] = mapped_column(String(64), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    slot_interval_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=15)
    min_booking_notice_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    max_booking_days_ahead: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    cancellation_deadline_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=24)
    allow_guest_booking: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    auto_confirm_bookings: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class BusinessHours(Base):
    __tablename__ = "business_hours"

    weekday: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    is_closed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    open_time: Mapped[time | None] = mapped_column(Time)
    close_time: Mapped[time | None] = mapped_column(Time)


class SalonClosure(Base):
    __tablename__ = "salon_closures"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    date: Mapped[date] = mapped_column(Date, nullable=False, unique=True)
    reason: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
