import uuid
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.common import Name, ORMModel, Phone

Password = Annotated[str, Field(min_length=10, max_length=128)]


class RegisterRequest(BaseModel):
    email: EmailStr
    password: Password
    full_name: Name
    phone: Phone | None = None

    @field_validator("password")
    @classmethod
    def password_strength(cls, value: str) -> str:
        if value.isdigit() or value.isalpha():
            raise ValueError("password must contain both letters and digits or symbols")
        return value

    @field_validator("full_name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("name must not be blank")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=128)]


class UserOut(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    role: str
    specialist_id: uuid.UUID | None = None


class ProfileUpdate(BaseModel):
    full_name: Name | None = None
    phone: Phone | None = None


class SessionOut(BaseModel):
    user: UserOut
    csrf_token: str


class PasswordChange(BaseModel):
    current_password: Annotated[str, Field(min_length=1, max_length=128)]
    new_password: Password

    @field_validator("new_password")
    @classmethod
    def strength(cls, value: str) -> str:
        if value.isdigit() or value.isalpha():
            raise ValueError("password must contain both letters and digits or symbols")
        return value
