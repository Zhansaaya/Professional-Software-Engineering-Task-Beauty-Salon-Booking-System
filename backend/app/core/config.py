"""Application configuration loaded from environment variables (and an optional .env file)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"

    database_url: str = "postgresql+psycopg://salon:salon@localhost:5432/salon"
    # Used to HMAC session tokens and booking-management tokens before storage.
    secret_key: str = Field(min_length=32)

    # Public URL of the frontend, used to build links in emails.
    frontend_url: str = "http://localhost:5173"
    # Comma-separated list of allowed browser origins.
    cors_origins: str = "http://localhost:5173"

    session_ttl_hours: int = Field(default=168, ge=1, le=24 * 30)
    session_cookie_name: str = "salon_session"
    csrf_cookie_name: str = "salon_csrf"
    csrf_header_name: str = "X-CSRF-Token"
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    # How long a booking-management link stays valid after the appointment ends.
    manage_token_grace_days: int = Field(default=7, ge=1, le=90)

    rate_limit_enabled: bool = True
    # Only enable behind a trusted reverse proxy that overwrites X-Forwarded-For.
    trust_proxy_headers: bool = False
    max_request_body_bytes: int = 64 * 1024

    email_provider: Literal["console", "smtp"] = "console"
    email_from: str = "Salon <no-reply@example.com>"
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_starttls: bool = False
    smtp_ssl: bool = False
    smtp_timeout_seconds: int = 10

    notification_max_attempts: int = Field(default=5, ge=1, le=20)
    reminder_hours_before: int = Field(default=24, ge=1, le=168)
    worker_poll_seconds: int = Field(default=15, ge=1, le=3600)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @model_validator(mode="after")
    def _production_safety(self) -> "Settings":
        if self.is_production:
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production")
            if "change-me" in self.secret_key:
                raise ValueError("SECRET_KEY must be replaced with a random value in production")
        if self.cookie_samesite == "none" and not self.cookie_secure:
            raise ValueError("COOKIE_SAMESITE=none requires COOKIE_SECURE=true")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
