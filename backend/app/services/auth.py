"""Registration, login and server-side sessions.

Sessions are opaque random tokens stored in an HttpOnly cookie; the database keeps only
an HMAC of the token. Each session carries its own CSRF token (double-submit pattern):
state-changing requests authenticated by cookie must echo it in the X-CSRF-Token header.
"""

import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    hash_password,
    hash_token,
    new_token,
    password_needs_rehash,
    verify_password,
)
from app.domain.errors import AuthenticationError, ConflictError
from app.domain.status import Role
from app.models import User, UserSession
from app.services import audit
from app.services.salon import utcnow


def normalize_email(email: str) -> str:
    return email.strip().lower()


def create_user(db: Session, *, email: str, password: str, full_name: str, phone: str | None, role: Role) -> User:
    email = normalize_email(email)
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise ConflictError("An account with this email already exists.", code="email_taken")
    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name.strip(),
        phone=phone or None,
        role=role.value,
    )
    db.add(user)
    db.flush()
    return user


def register_customer(db: Session, *, email: str, password: str, full_name: str, phone: str | None) -> User:
    # Self-registration can only ever create customers.
    user = create_user(db, email=email, password=password, full_name=full_name, phone=phone, role=Role.CUSTOMER)
    audit.record(db, actor=user, action="user.registered", entity_type="user", entity_id=user.id)
    db.commit()
    return user


def authenticate(db: Session, email: str, password: str) -> User:
    user = db.scalars(select(User).where(User.email == normalize_email(email))).one_or_none()
    if user is None:
        verify_password(password, DUMMY_PASSWORD_HASH)  # equalise timing
        raise AuthenticationError("Invalid email or password.", code="invalid_credentials")
    if not verify_password(password, user.password_hash) or not user.is_active:
        raise AuthenticationError("Invalid email or password.", code="invalid_credentials")
    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    return user


def start_session(db: Session, user: User, *, now: datetime | None = None) -> tuple[str, UserSession]:
    now = now or utcnow()
    token = new_token()
    session = UserSession(
        user_id=user.id,
        token_hash=hash_token(token),
        csrf_token=secrets.token_urlsafe(24),
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(hours=get_settings().session_ttl_hours),
    )
    db.add(session)
    user.last_login_at = now
    # Opportunistic cleanup of this user's expired sessions.
    db.execute(delete(UserSession).where(UserSession.user_id == user.id, UserSession.expires_at < now))
    db.commit()
    return token, session


def resolve_session(db: Session, token: str, *, now: datetime | None = None) -> UserSession | None:
    now = now or utcnow()
    session = db.scalars(select(UserSession).where(UserSession.token_hash == hash_token(token))).one_or_none()
    if session is None or session.expires_at <= now or not session.user.is_active:
        return None
    # Throttle last_seen writes to once every 5 minutes.
    if now - session.last_seen_at > timedelta(minutes=5):
        session.last_seen_at = now
        db.commit()
    return session


def end_session(db: Session, session: UserSession) -> None:
    db.delete(session)
    db.commit()


def revoke_all_sessions(db: Session, user: User) -> None:
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
