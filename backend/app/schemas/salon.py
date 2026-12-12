import uuid
from datetime import date, time
from typing import Annotated, Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.schemas.common import AwareDatetime, ORMModel, UtcDatetime


class BusinessHoursOut(ORMModel):
    weekday: int
    is_closed: bool
    open_time: time | None
    close_time: time | None


class BusinessHoursIn(BaseModel):
    weekday: Annotated[int, Field(ge=0, le=6)]
    is_closed: bool
    open_time: time | None = None
    close_time: time | None = None

    @model_validator(mode="after")
    def check(self) -> "BusinessHoursIn":
        if self.is_closed:
            self.open_time = None
            self.close_time = None
        elif self.open_time is None or self.close_time is None or self.open_time >= self.close_time:
            raise ValueError("open_time must be before close_time on open days")
        return self


class SalonPublic(BaseModel):
    salon_name: str
    tagline: str
    phone: str
    email: str
    address: str
    timezone: str
    currency: str
    slot_interval_minutes: int
    cancellation_deadline_hours: int
    allow_guest_booking: bool
    max_booking_days_ahead: int
    business_hours: list[BusinessHoursOut]
    closures: list[date]


class SalonSettingsOut(ORMModel):
    salon_name: str
    tagline: str
    phone: str
    email: str
    address: str
    timezone: str
    currency: str
    slot_interval_minutes: int
    min_booking_notice_minutes: int
    max_booking_days_ahead: int
    cancellation_deadline_hours: int
    allow_guest_booking: bool
    auto_confirm_bookings: bool


class SalonSettingsUpdate(BaseModel):
    salon_name: Annotated[str, Field(min_length=1, max_length=120)]
    tagline: Annotated[str, Field(max_length=200)] = ""
    phone: Annotated[str, Field(max_length=32)] = ""
    email: EmailStr | Annotated[str, Field(max_length=0)] = ""
    address: Annotated[str, Field(max_length=300)] = ""
    timezone: str
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    slot_interval_minutes: Annotated[int, Field(ge=5, le=120)]
    min_booking_notice_minutes: Annotated[int, Field(ge=0, le=10080)]
    max_booking_days_ahead: Annotated[int, Field(ge=1, le=365)]
    cancellation_deadline_hours: Annotated[int, Field(ge=0, le=720)]
    allow_guest_booking: bool
    auto_confirm_bookings: bool

    @field_validator("timezone")
    @classmethod
    def iana_zone(cls, value: str) -> str:
        if value not in available_timezones():
            raise ValueError("must be an IANA time zone such as Asia/Almaty")
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:  # pragma: no cover
            raise ValueError("unknown time zone") from exc
        return value


class ClosureIn(BaseModel):
    date: date
    reason: Annotated[str, Field(max_length=200)] = ""


class ClosureOut(ORMModel):
    id: uuid.UUID
    date: date
    reason: str


class TimeOffIn(BaseModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    reason: Annotated[str, Field(max_length=200)] = ""

    @model_validator(mode="after")
    def check_order(self) -> "TimeOffIn":
        if self.starts_at >= self.ends_at:
            raise ValueError("starts_at must be before ends_at")
        return self


class NotificationOut(ORMModel):
    id: uuid.UUID
    appointment_id: uuid.UUID | None
    kind: str
    recipient: str
    subject: str
    status: str
    attempts: int
    last_error: str
    next_attempt_at: UtcDatetime
    sent_at: UtcDatetime | None
    created_at: UtcDatetime


class AuditEventOut(ORMModel):
    id: int
    occurred_at: UtcDatetime
    actor_user_id: uuid.UUID | None
    actor_role: str
    action: str
    entity_type: str
    entity_id: str
    details: dict[str, Any]


class OverviewAppointment(BaseModel):
    id: uuid.UUID
    reference: str
    starts_at: UtcDatetime
    service_name: str
    specialist_name: str
    contact_name: str
    status: str


class OverviewOut(BaseModel):
    timezone: str
    currency: str
    period_label: str
    today_appointments: int
    upcoming_appointments: int
    completed_visits: int
    cancelled_appointments: int
    no_shows: int
    revenue_paid_minor: int
    revenue_unpaid_completed_minor: int
    pending_confirmation: int
    awaiting_outcome: int
    failed_notifications: int
    next_appointments: list[OverviewAppointment]
