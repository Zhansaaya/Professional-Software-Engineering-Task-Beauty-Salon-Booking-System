import uuid
from datetime import date, time
from typing import Annotated

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import ORMModel, UtcDatetime

Slug = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")]


class CategoryOut(ORMModel):
    id: uuid.UUID
    slug: str
    name: str
    sort_order: int


class CategoryCreate(BaseModel):
    slug: Slug
    name: Annotated[str, Field(min_length=1, max_length=80)]
    sort_order: int = 0


class ServiceOut(ORMModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    category: CategoryOut | None
    price_minor: int
    currency: str
    duration_minutes: int
    buffer_minutes: int
    is_active: bool
    is_bookable: bool
    specialist_ids: list[uuid.UUID]


class ServiceWrite(BaseModel):
    slug: Slug
    name: Annotated[str, Field(min_length=1, max_length=120)]
    description: Annotated[str, Field(max_length=2000)] = ""
    category_id: uuid.UUID | None = None
    price_minor: Annotated[int, Field(ge=0, le=1_000_000_000)]
    duration_minutes: Annotated[int, Field(ge=5, le=600)]
    buffer_minutes: Annotated[int, Field(ge=0, le=240)] = 0
    is_active: bool = True
    sort_order: int = 0

    @field_validator("duration_minutes", "buffer_minutes")
    @classmethod
    def five_minute_steps(cls, value: int) -> int:
        if value % 5:
            raise ValueError("must be a multiple of 5 minutes")
        return value


class ServiceUpdate(BaseModel):
    slug: Slug | None = None
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    description: Annotated[str, Field(max_length=2000)] | None = None
    category_id: uuid.UUID | None = None
    price_minor: Annotated[int, Field(ge=0, le=1_000_000_000)] | None = None
    duration_minutes: Annotated[int, Field(ge=5, le=600, multiple_of=5)] | None = None
    buffer_minutes: Annotated[int, Field(ge=0, le=240, multiple_of=5)] | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class WeeklyInterval(BaseModel):
    weekday: Annotated[int, Field(ge=0, le=6)]
    start_time: time
    end_time: time

    @model_validator(mode="after")
    def check_order(self) -> "WeeklyInterval":
        if self.start_time >= self.end_time:
            raise ValueError("start_time must be before end_time")
        if self.start_time.second or self.end_time.second or self.start_time.microsecond:
            raise ValueError("times must be whole minutes")
        return self


class WeeklyIntervalOut(ORMModel):
    weekday: int
    start_time: time
    end_time: time


class TimeOffOut(ORMModel):
    id: uuid.UUID
    starts_at: UtcDatetime
    ends_at: UtcDatetime
    reason: str


class SpecialistPublic(ORMModel):
    id: uuid.UUID
    slug: str
    display_name: str
    title: str
    bio: str
    service_ids: list[uuid.UUID]
    working_hours: list[WeeklyIntervalOut]


class SpecialistAdmin(SpecialistPublic):
    is_active: bool
    sort_order: int
    breaks: list[WeeklyIntervalOut]
    account_email: str | None


class SpecialistWrite(BaseModel):
    slug: Slug
    display_name: Annotated[str, Field(min_length=1, max_length=120)]
    title: Annotated[str, Field(max_length=120)] = ""
    bio: Annotated[str, Field(max_length=2000)] = ""
    is_active: bool = True
    sort_order: int = 0


class SpecialistUpdate(BaseModel):
    slug: Slug | None = None
    display_name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    title: Annotated[str, Field(max_length=120)] | None = None
    bio: Annotated[str, Field(max_length=2000)] | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class SlotOut(BaseModel):
    starts_at: UtcDatetime
    local_time: str
    specialist_ids: list[uuid.UUID]


class SlotsResponse(BaseModel):
    date: date
    timezone: str
    service_id: uuid.UUID
    duration_minutes: int
    slots: list[SlotOut]


class AvailableDatesResponse(BaseModel):
    timezone: str
    dates: list[date]
