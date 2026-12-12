import uuid
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.common import AwareDatetime, Name, ORMModel, UtcDatetime


class ContactIn(BaseModel):
    name: Name
    email: EmailStr
    phone: Annotated[str, Field(min_length=5, max_length=32, pattern=r"^[0-9+()\-\s]+$")]

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("name must not be blank")
        return value


class BookingCreate(BaseModel):
    service_id: uuid.UUID
    # None means "any qualified specialist who is free at that time".
    specialist_id: uuid.UUID | None = None
    starts_at: AwareDatetime
    contact: ContactIn | None = None
    notes: Annotated[str, Field(max_length=500)] = ""


class RescheduleRequest(BaseModel):
    starts_at: AwareDatetime
    specialist_id: uuid.UUID | None = None


class CancelRequest(BaseModel):
    reason: Annotated[str, Field(max_length=300)] = ""


class AppointmentOut(ORMModel):
    id: uuid.UUID
    reference: str
    status: str
    service_id: uuid.UUID
    service_name: str
    specialist_id: uuid.UUID
    specialist_name: str
    starts_at: UtcDatetime
    ends_at: UtcDatetime
    duration_minutes: int
    price_minor: int
    currency: str
    timezone: str
    notes: str
    contact_name: str
    contact_email: str
    contact_phone: str
    is_paid: bool
    cancelled_at: UtcDatetime | None
    cancellation_reason: str
    change_deadline: UtcDatetime
    can_change: bool
    created_at: UtcDatetime


class BookingCreated(BaseModel):
    appointment: AppointmentOut
    # Returned exactly once; only a keyed hash is stored server-side.
    manage_token: str
    manage_url: str


class AdminAppointmentCreate(BookingCreate):
    contact: ContactIn  # type: ignore[assignment]
    status: Annotated[str, Field(pattern="^(pending|confirmed)$")] = "confirmed"


class StatusChange(BaseModel):
    status: Annotated[str, Field(pattern="^(confirmed|completed|cancelled|no_show)$")]
    reason: Annotated[str, Field(max_length=300)] = ""
    is_paid: bool | None = None


class PaymentUpdate(BaseModel):
    is_paid: bool


class CustomerSummary(BaseModel):
    email: str
    name: str
    phone: str
    is_registered: bool
    visits: int
    completed_visits: int
    last_visit_at: UtcDatetime | None
    next_visit_at: UtcDatetime | None


class ContactHistory(BaseModel):
    customer: CustomerSummary
    appointments: list[AppointmentOut]
