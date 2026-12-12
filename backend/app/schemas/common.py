from datetime import UTC, datetime
from typing import Annotated, Generic, TypeVar

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, PlainSerializer

T = TypeVar("T")


def _require_aware(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("timestamp must include a UTC offset, e.g. 2030-01-01T10:00:00Z")
    return value.astimezone(UTC)


def _serialize_utc(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


# Incoming timestamps must be offset-aware; they are normalised to UTC.
AwareDatetime = Annotated[datetime, AfterValidator(_require_aware)]
# Outgoing timestamps are always ISO-8601 in UTC with a trailing "Z".
UtcDatetime = Annotated[datetime, PlainSerializer(_serialize_utc, return_type=str)]

Name = Annotated[str, Field(min_length=1, max_length=120)]
Phone = Annotated[str, Field(max_length=32, pattern=r"^[0-9+()\-\s]*$")]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class ErrorBody(BaseModel):
    code: str
    message: str
    details: object | None = None


class ErrorResponse(BaseModel):
    error: ErrorBody


class Message(BaseModel):
    message: str
