import uuid
from collections.abc import Iterator
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rate_limit import limiter
from app.db.session import SessionLocal, engine
from app.domain.status import Role
from app.main import app
from app.models import RecurringBreak, Service, Specialist, WorkingHours
from app.notifications.providers import InMemoryEmailProvider, set_provider_override
from app.scheduling.engine import local_to_utc
from app.services.auth import create_user

BACKEND_DIR = Path(__file__).resolve().parents[2]
PASSWORD = "Correct-horse-42"
TZ = ZoneInfo("Asia/Almaty")

TABLES = [
    "audit_events",
    "notifications",
    "appointments",
    "time_off",
    "recurring_breaks",
    "working_hours",
    "specialist_services",
    "specialists",
    "services",
    "service_categories",
    "salon_closures",
    "user_sessions",
    "users",
]


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> Iterator[None]:
    url = get_settings().database_url
    if "test" not in url.rsplit("/", 1)[-1]:
        pytest.exit(f"Refusing to run destructive tests against non-test database: {url}", returncode=2)
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def clean_state() -> Iterator[InMemoryEmailProvider]:
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(TABLES)} RESTART IDENTITY CASCADE"))
        conn.execute(
            text(
                "UPDATE salon_settings SET timezone='Asia/Almaty', currency='KZT', slot_interval_minutes=30, "
                "min_booking_notice_minutes=60, max_booking_days_ahead=60, cancellation_deadline_hours=24, "
                "allow_guest_booking=true, auto_confirm_bookings=false"
            )
        )
        # Open every day 09:00-21:00 so tests do not depend on the current weekday.
        conn.execute(text("UPDATE business_hours SET is_closed=false, open_time='09:00', close_time='21:00'"))
    limiter.reset()
    provider = InMemoryEmailProvider()
    set_provider_override(provider)
    yield provider
    set_provider_override(None)


@pytest.fixture
def db() -> Iterator[Session]:
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def future_day(days: int = 7) -> date:
    return datetime.now(TZ).date() + timedelta(days=days)


def at(day: date, hh: int, mm: int = 0) -> datetime:
    result = local_to_utc(day, time(hh, mm), TZ)
    assert result is not None
    return result


def iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


@pytest.fixture
def catalog(db: Session) -> dict:
    """One service, two qualified specialists working 10:00-18:00 daily with a 13:00-14:00 break."""
    service = Service(slug="cut", name="Haircut", price_minor=1_200_000, duration_minutes=60, buffer_minutes=0)
    other = Service(slug="nails", name="Manicure", price_minor=650_000, duration_minutes=60)
    db.add_all([service, other])
    db.flush()
    specs = []
    for slug in ("anna", "bella"):
        spec = Specialist(slug=slug, display_name=slug.title())
        spec.services = [service]
        db.add(spec)
        db.flush()
        for wd in range(7):
            db.add(WorkingHours(specialist_id=spec.id, weekday=wd, start_time=time(10), end_time=time(18)))
            db.add(RecurringBreak(specialist_id=spec.id, weekday=wd, start_time=time(13), end_time=time(14)))
        specs.append(spec)
    db.commit()
    return {"service": service, "other_service": other, "anna": specs[0], "bella": specs[1]}


def make_user(db: Session, role: Role, email: str | None = None) -> dict:
    email = email or f"{role.value}-{uuid.uuid4().hex[:6]}@example.com"
    user = create_user(
        db, email=email, password=PASSWORD, full_name=f"Test {role.value}", phone="+77000000000", role=role
    )
    db.commit()
    return {"id": user.id, "email": email}


def login(client: TestClient, email: str, password: str = PASSWORD) -> TestClient:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    client.headers["X-CSRF-Token"] = res.json()["csrf_token"]
    return client


@pytest.fixture
def admin_client(db: Session) -> TestClient:
    user = make_user(db, Role.ADMIN)
    return login(TestClient(app), user["email"])


def booking_payload(service_id, starts_at: datetime, specialist_id=None, email="guest@example.com") -> dict:
    return {
        "service_id": str(service_id),
        "specialist_id": str(specialist_id) if specialist_id else None,
        "starts_at": iso(starts_at),
        "contact": {"name": "Guest Person", "email": email, "phone": "+7 700 123 4567"},
        "notes": "",
    }
