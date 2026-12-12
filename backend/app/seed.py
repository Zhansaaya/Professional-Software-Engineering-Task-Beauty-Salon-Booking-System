"""Idempotent demo data.

Every record created here is fictional and labelled as demo data:
* the salon name ends with "(demo)" — only applied while the settings still hold the
  migration default, so real settings are never overwritten;
* services / specialists / categories are matched by slug and only inserted if missing;
* demo bookings use source = 'demo', is_demo = true and @example.com addresses, and are
  only created when no demo bookings exist yet.
Nothing here runs on application startup.
"""

import secrets
import uuid
from datetime import time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import new_booking_reference
from app.domain.status import Role
from app.models import (
    Appointment,
    RecurringBreak,
    Service,
    ServiceCategory,
    Specialist,
    User,
    WorkingHours,
)
from app.scheduling.engine import local_to_utc
from app.services.auth import create_user
from app.services.availability import specialist_slots
from app.services.salon import get_salon_settings, local_today, salon_tz, utcnow

CATEGORIES = [
    ("hair", "Hair", 1),
    ("nails", "Nails", 2),
    ("skin", "Skin & Face", 3),
    ("brows-lashes", "Brows & Lashes", 4),
]

# slug, name, category, price (KZT), duration, buffer, active, description
SERVICES = [
    (
        "womens-cut",
        "Women's haircut & styling",
        "hair",
        12000,
        60,
        10,
        True,
        "Consultation, precision cut, wash and a finished blow-dry tailored to your hair type.",
    ),
    (
        "mens-cut",
        "Men's haircut",
        "hair",
        7000,
        45,
        0,
        True,
        "Clipper and scissor work, neckline clean-up and styling advice.",
    ),
    (
        "balayage",
        "Balayage colouring",
        "hair",
        45000,
        180,
        15,
        True,
        "Hand-painted, soft-graded colour with toner and a bond-protecting treatment.",
    ),
    (
        "blow-dry",
        "Signature blow-dry",
        "hair",
        8000,
        45,
        0,
        True,
        "Wash and a long-lasting blow-dry: smooth, voluminous or soft waves.",
    ),
    (
        "classic-manicure",
        "Classic manicure",
        "nails",
        6500,
        60,
        0,
        True,
        "Cuticle care, shaping, hand massage and regular polish.",
    ),
    (
        "gel-manicure",
        "Gel polish manicure",
        "nails",
        9500,
        90,
        10,
        True,
        "Long-wear gel colour with careful cuticle work and a glossy finish.",
    ),
    (
        "spa-pedicure",
        "Spa pedicure",
        "nails",
        10000,
        75,
        10,
        True,
        "Foot soak, exfoliation, nail care, massage and polish of your choice.",
    ),
    (
        "signature-facial",
        "Signature facial",
        "skin",
        18000,
        75,
        15,
        True,
        "Double cleanse, gentle exfoliation, mask and lifting massage for radiant skin.",
    ),
    (
        "brow-shaping",
        "Brow shaping & tint",
        "brows-lashes",
        6000,
        45,
        0,
        True,
        "Mapping, shaping and a natural-looking tint that frames the face.",
    ),
    (
        "lash-lift",
        "Lash lift & tint",
        "brows-lashes",
        11000,
        60,
        0,
        True,
        "A curl that lasts six to eight weeks, finished with a nourishing serum.",
    ),
    (
        "bridal-trial",
        "Bridal hair trial",
        "hair",
        25000,
        120,
        15,
        False,
        "Seasonal service — currently unavailable for online booking.",
    ),
]

# slug, name, title, bio, services, working days, hours, break
SPECIALISTS = [
    (
        "aigerim",
        "Aigerim S.",
        "Senior stylist & colourist",
        "Twelve years behind the chair with a love for soft, lived-in colour and cuts that grow out beautifully.",
        ["womens-cut", "balayage", "blow-dry", "bridal-trial"],
        [0, 1, 2, 3, 4],
        (time(10), time(19)),
        (time(14), time(15)),
    ),
    (
        "daniyar",
        "Daniyar O.",
        "Barber & stylist",
        "Clean lines, classic shapes and modern texture. Known for unhurried consultations.",
        ["mens-cut", "womens-cut", "blow-dry"],
        [1, 2, 3, 4, 5],
        (time(11), time(20)),
        (time(15), time(15, 30)),
    ),
    (
        "madina",
        "Madina K.",
        "Nail artist",
        "Meticulous cuticle work and minimalist nail art; certified in hygienic hardware manicure.",
        ["classic-manicure", "gel-manicure", "spa-pedicure"],
        [0, 2, 3, 4, 5],
        (time(10), time(18)),
        (time(13), time(14)),
    ),
    (
        "elena",
        "Elena K.",
        "Aesthetician & brow specialist",
        "Calm, results-driven skin treatments and natural brows. Trained in medical-grade skincare.",
        ["signature-facial", "brow-shaping", "lash-lift"],
        [0, 1, 2, 3, 4],
        (time(12), time(20)),
        (time(16), time(16, 30)),
    ),
]

DEMO_CUSTOMERS = [
    ("Demo Client Asel", "asel.demo@example.com", "+7 700 000 0001"),
    ("Demo Client Timur", "timur.demo@example.com", "+7 700 000 0002"),
    ("Demo Client Dana", "dana.demo@example.com", "+7 700 000 0003"),
    ("Demo Client Olga", "olga.demo@example.com", "+7 700 000 0004"),
    ("Demo Client Arman", "arman.demo@example.com", "+7 700 000 0005"),
]


def _ensure_catalog(db: Session, report: list[str]) -> tuple[dict[str, Service], dict[str, Specialist]]:
    categories = {c.slug: c for c in db.scalars(select(ServiceCategory))}
    for slug, name, order in CATEGORIES:
        if slug not in categories:
            categories[slug] = ServiceCategory(slug=slug, name=name, sort_order=order)
            db.add(categories[slug])
            report.append(f"+ category {slug}")
    db.flush()

    services = {s.slug: s for s in db.scalars(select(Service))}
    for order, (slug, name, cat, price, duration, buffer, active, desc) in enumerate(SERVICES):
        if slug not in services:
            services[slug] = Service(
                slug=slug,
                name=name,
                category_id=categories[cat].id,
                price_minor=price * 100,
                duration_minutes=duration,
                buffer_minutes=buffer,
                is_active=active,
                sort_order=order,
                description=desc,
            )
            db.add(services[slug])
            report.append(f"+ service {slug}")
    db.flush()

    specialists = {s.slug: s for s in db.scalars(select(Specialist))}
    for order, (slug, name, title, bio, svc, days, hours, brk) in enumerate(SPECIALISTS):
        if slug in specialists:
            continue
        spec = Specialist(slug=slug, display_name=name, title=title, bio=bio, sort_order=order)
        spec.services = [services[s] for s in svc]
        db.add(spec)
        db.flush()
        for day in days:
            db.add(WorkingHours(specialist_id=spec.id, weekday=day, start_time=hours[0], end_time=hours[1]))
            db.add(RecurringBreak(specialist_id=spec.id, weekday=day, start_time=brk[0], end_time=brk[1]))
        specialists[slug] = spec
        report.append(f"+ specialist {slug} (with weekly schedule)")
    db.flush()
    return services, specialists


def _demo_appointment(
    settings, service: Service, spec: Specialist, start, contact, status: str, paid: bool = False
) -> Appointment:
    end = start + timedelta(minutes=service.duration_minutes)
    return Appointment(
        id=uuid.uuid4(),
        reference=new_booking_reference(),
        contact_name=contact[0],
        contact_email=contact[1],
        contact_phone=contact[2],
        service_id=service.id,
        specialist_id=spec.id,
        starts_at=start,
        ends_at=end,
        blocked_until=end + timedelta(minutes=service.buffer_minutes),
        service_name_snapshot=service.name,
        specialist_name_snapshot=spec.display_name,
        price_minor_snapshot=service.price_minor,
        currency_snapshot=settings.currency,
        duration_minutes_snapshot=service.duration_minutes,
        buffer_minutes_snapshot=service.buffer_minutes,
        status=status,
        is_paid=paid,
        notes="Demo booking",
        source="demo",
        is_demo=True,
        cancelled_at=utcnow() if status == "cancelled" else None,
        cancellation_reason="Demo cancellation" if status == "cancelled" else "",
    )


def _ensure_bookings(
    db: Session, services: dict[str, Service], specialists: dict[str, Specialist], report: list[str]
) -> None:
    if db.scalar(select(Appointment.id).where(Appointment.is_demo.is_(True)).limit(1)) is not None:
        report.append("= demo bookings already present, skipped")
        return
    settings = get_salon_settings(db)
    tz = salon_tz(settings)
    today = local_today(settings)
    plan = [
        ("aigerim", "womens-cut"),
        ("madina", "gel-manicure"),
        ("elena", "signature-facial"),
        ("daniyar", "mens-cut"),
        ("aigerim", "balayage"),
        ("madina", "classic-manicure"),
        ("elena", "brow-shaping"),
        ("daniyar", "blow-dry"),
        ("madina", "spa-pedicure"),
        ("elena", "lash-lift"),
    ]
    created = 0
    for i, (spec_slug, svc_slug) in enumerate(plan):
        spec, service = specialists[spec_slug], services[svc_slug]
        for offset in range(1 + i % 5, 15):
            day = today + timedelta(days=offset)
            slots = specialist_slots(db, settings, service, spec, day)
            if slots:
                start = slots[min(len(slots) - 1, (i * 3) % len(slots))]
                status = "confirmed" if i % 3 else "pending"
                db.add(
                    _demo_appointment(settings, service, spec, start, DEMO_CUSTOMERS[i % len(DEMO_CUSTOMERS)], status)
                )
                db.flush()
                created += 1
                break
    # A few past visits so the dashboard has history.
    past = [
        ("aigerim", "womens-cut", 1, time(11), "completed", True),
        ("madina", "gel-manicure", 2, time(12), "completed", True),
        ("elena", "signature-facial", 3, time(13), "completed", False),
        ("daniyar", "mens-cut", 4, time(16), "no_show", False),
        ("madina", "classic-manicure", 5, time(10), "cancelled", False),
    ]
    for j, (spec_slug, svc_slug, days_ago, wall, status, paid) in enumerate(past):
        start = local_to_utc(today - timedelta(days=days_ago), wall, tz)
        if start is None:
            continue
        db.add(
            _demo_appointment(
                settings,
                services[svc_slug],
                specialists[spec_slug],
                start,
                DEMO_CUSTOMERS[j % len(DEMO_CUSTOMERS)],
                status,
                paid,
            )
        )
        db.flush()
        created += 1
    report.append(f"+ {created} demo bookings")


def _ensure_accounts(db: Session, specialists: dict[str, Specialist], password: str | None, report: list[str]) -> None:
    generated = password is None
    password = password or f"Demo-{secrets.token_urlsafe(9)}"
    if len(password) < 10 or password.isalpha() or password.isdigit():
        raise SystemExit("DEMO_ACCOUNT_PASSWORD must be at least 10 characters and mix letters with digits/symbols.")
    created: list[str] = []
    for slug, spec in specialists.items():
        if spec.user_id is not None:
            continue
        email = f"{slug}.specialist.demo@example.com"
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            continue
        user = create_user(
            db, email=email, password=password, full_name=spec.display_name, phone=None, role=Role.SPECIALIST
        )
        spec.user_id = user.id
        created.append(email)
    customer_email = "customer.demo@example.com"
    if db.scalar(select(User.id).where(User.email == customer_email)) is None:
        create_user(
            db,
            email=customer_email,
            password=password,
            full_name="Demo Customer",
            phone="+7 700 000 0099",
            role=Role.CUSTOMER,
        )
        created.append(customer_email)
    if created:
        report.append("+ demo accounts: " + ", ".join(created))
        report.append(f"  password: {password}" if generated else "  password: value of DEMO_ACCOUNT_PASSWORD")
    else:
        report.append("= demo accounts already present")


def seed_demo(db: Session, *, with_accounts: bool = False, password: str | None = None) -> list[str]:
    report: list[str] = []
    settings = get_salon_settings(db)
    if settings.salon_name == "My Salon":
        settings.salon_name = "Maison Ivoire (demo)"
        settings.tagline = "Quiet luxury for hair, nails and skin"
        settings.phone = "+7 700 000 0000"
        settings.email = "hello@example.com"
        settings.address = "12 Demo Avenue, Almaty (fictional address)"
        report.append("+ demo salon profile")
    services, specialists = _ensure_catalog(db, report)
    _ensure_bookings(db, services, specialists, report)
    if with_accounts:
        _ensure_accounts(db, specialists, password, report)
    db.commit()
    report.append("Demo data ready.")
    return report
