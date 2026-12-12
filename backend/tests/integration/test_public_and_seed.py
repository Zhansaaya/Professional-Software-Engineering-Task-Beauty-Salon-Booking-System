from app.models import Appointment, Service, Specialist
from app.seed import seed_demo


def test_health(client):
    assert client.get("/api/v1/health/live").json() == {"status": "ok"}
    ready = client.get("/api/v1/health/ready")
    assert ready.status_code == 200 and ready.json()["database"] == "ok"


def test_public_catalogue(client, catalog):
    services = client.get("/api/v1/services").json()
    assert {s["slug"] for s in services} == {"cut", "nails"}
    cut = next(s for s in services if s["slug"] == "cut")
    assert cut["is_bookable"] is True and len(cut["specialist_ids"]) == 2
    nails = next(s for s in services if s["slug"] == "nails")
    assert nails["is_bookable"] is False  # nobody provides it
    specialists = client.get("/api/v1/specialists", params={"service_id": cut["id"]}).json()
    assert {s["slug"] for s in specialists} == {"anna", "bella"}
    salon = client.get("/api/v1/salon").json()
    assert salon["timezone"] == "Asia/Almaty" and salon["currency"] == "KZT"
    assert len(salon["business_hours"]) == 7


def test_openapi_available(client):
    spec = client.get("/api/openapi.json").json()
    assert "/api/v1/bookings" in spec["paths"]


def test_error_format_for_unknown_route(client):
    res = client.get("/api/v1/does-not-exist")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "not_found"


def test_large_body_rejected(client):
    res = client.post("/api/v1/bookings", content=b"x" * 70_000, headers={"Content-Type": "application/json"})
    assert res.status_code == 413


def test_seed_is_idempotent(db):
    seed_demo(db)
    counts = (db.query(Service).count(), db.query(Specialist).count(), db.query(Appointment).count())
    seed_demo(db)
    assert (db.query(Service).count(), db.query(Specialist).count(), db.query(Appointment).count()) == counts
    assert counts[0] >= 10 and counts[1] == 4
    assert all(a.is_demo for a in db.query(Appointment).all())


def test_seed_does_not_overwrite_real_settings(db):
    from app.models import SalonSettings

    db.get(SalonSettings, 1).salon_name = "Real Salon"
    db.commit()
    seed_demo(db)
    assert db.get(SalonSettings, 1).salon_name == "Real Salon"
