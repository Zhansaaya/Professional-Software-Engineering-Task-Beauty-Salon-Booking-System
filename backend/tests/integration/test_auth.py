from fastapi.testclient import TestClient

from app.domain.status import Role
from app.main import app

from .conftest import PASSWORD, login, make_user


def test_register_creates_customer_session(client: TestClient):
    res = client.post(
        "/api/v1/auth/register",
        json={"email": "New@Example.com", "password": PASSWORD, "full_name": "  New Person ", "phone": "+7 701 000"},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["user"]["role"] == "customer"
    assert body["user"]["email"] == "new@example.com"
    assert body["user"]["full_name"] == "New Person"
    assert "salon_session" in res.cookies
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "new@example.com"


def test_register_cannot_choose_role(client: TestClient):
    res = client.post(
        "/api/v1/auth/register",
        json={"email": "x@example.com", "password": PASSWORD, "full_name": "X", "role": "admin"},
    )
    assert res.status_code == 201
    assert res.json()["user"]["role"] == "customer"


def test_register_duplicate_email(client: TestClient):
    payload = {"email": "dup@example.com", "password": PASSWORD, "full_name": "Dup"}
    assert client.post("/api/v1/auth/register", json=payload).status_code == 201
    res = TestClient(app).post("/api/v1/auth/register", json=payload)
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "email_taken"


def test_weak_password_rejected(client: TestClient):
    res = client.post("/api/v1/auth/register", json={"email": "w@example.com", "password": "short", "full_name": "W"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "validation_error"


def test_password_is_hashed(db, client: TestClient):
    user = make_user(db, Role.CUSTOMER)
    from app.models import User

    stored = db.get(User, user["id"])
    assert stored.password_hash.startswith("$argon2")
    assert PASSWORD not in stored.password_hash


def test_invalid_credentials(db, client: TestClient):
    user = make_user(db, Role.CUSTOMER)
    res = client.post("/api/v1/auth/login", json={"email": user["email"], "password": "Wrong-password-1"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "invalid_credentials"
    res = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Wrong-password-1"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "invalid_credentials"


def test_logout_revokes_session(db):
    user = make_user(db, Role.CUSTOMER)
    c = login(TestClient(app), user["email"])
    assert c.get("/api/v1/auth/me").status_code == 200
    assert c.post("/api/v1/auth/logout").status_code == 200
    assert c.get("/api/v1/auth/me").status_code == 401


def test_csrf_required_for_cookie_authenticated_writes(db):
    user = make_user(db, Role.CUSTOMER)
    c = login(TestClient(app), user["email"])
    del c.headers["X-CSRF-Token"]
    res = c.patch("/api/v1/auth/me", json={"full_name": "Changed"})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "csrf_failed"
    c.headers["X-CSRF-Token"] = "forged"
    assert c.patch("/api/v1/auth/me", json={"full_name": "Changed"}).status_code == 403


def test_expired_session_is_rejected(db):
    from datetime import UTC, datetime, timedelta

    from app.models import UserSession

    user = make_user(db, Role.CUSTOMER)
    c = login(TestClient(app), user["email"])
    for s in db.query(UserSession).all():
        s.expires_at = datetime.now(UTC) - timedelta(minutes=1)
        s.created_at = s.expires_at - timedelta(hours=1)
    db.commit()
    assert c.get("/api/v1/auth/me").status_code == 401


def test_login_rate_limited(db, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    user = make_user(db, Role.CUSTOMER)
    c = TestClient(app)
    codes = [
        c.post("/api/v1/auth/login", json={"email": user["email"], "password": "Wrong-password-1"}).status_code
        for _ in range(10)
    ]
    assert 429 in codes


def test_change_password_revokes_other_sessions(db):
    user = make_user(db, Role.CUSTOMER)
    first = login(TestClient(app), user["email"])
    second = login(TestClient(app), user["email"])
    bad = first.post("/api/v1/auth/password", json={"current_password": "nope", "new_password": "Brand-new-pass-7"})
    assert bad.status_code == 401
    ok = first.post("/api/v1/auth/password", json={"current_password": PASSWORD, "new_password": "Brand-new-pass-7"})
    assert ok.status_code == 200
    assert second.get("/api/v1/auth/me").status_code == 401
    assert (
        TestClient(app)
        .post("/api/v1/auth/login", json={"email": user["email"], "password": "Brand-new-pass-7"})
        .status_code
        == 200
    )
