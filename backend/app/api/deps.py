"""Request-scoped dependencies: database session, current user, role checks, CSRF."""

from collections.abc import Callable
from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import tokens_equal
from app.db.session import get_db
from app.domain.errors import AuthenticationError, PermissionDeniedError
from app.domain.status import Role
from app.models import Specialist, User, UserSession
from app.services.auth import resolve_session

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


@dataclass
class AuthContext:
    user: User | None
    session: UserSession | None


def get_auth(request: Request, db: Session = Depends(get_db)) -> AuthContext:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return AuthContext(None, None)
    session = resolve_session(db, token)
    if session is None:
        return AuthContext(None, None)
    if request.method not in SAFE_METHODS:
        header = request.headers.get(settings.csrf_header_name, "")
        if not header or not tokens_equal(header, session.csrf_token):
            raise PermissionDeniedError("Missing or invalid CSRF token.", code="csrf_failed")
    return AuthContext(session.user, session)


def optional_user(auth: AuthContext = Depends(get_auth)) -> User | None:
    return auth.user


def current_user(auth: AuthContext = Depends(get_auth)) -> User:
    if auth.user is None:
        raise AuthenticationError("Please sign in to continue.")
    return auth.user


def require_roles(*roles: Role) -> Callable[..., User]:
    allowed = {r.value for r in roles}

    def dependency(user: User = Depends(current_user)) -> User:
        if user.role not in allowed:
            raise PermissionDeniedError("You do not have permission to perform this action.")
        return user

    return dependency


require_admin = require_roles(Role.ADMIN)
require_specialist = require_roles(Role.SPECIALIST)
require_customer = require_roles(Role.CUSTOMER)


def current_specialist(user: User = Depends(require_specialist), db: Session = Depends(get_db)) -> Specialist:
    spec = db.scalars(select(Specialist).where(Specialist.user_id == user.id)).one_or_none()
    if spec is None:
        raise PermissionDeniedError("This account is not linked to a specialist profile.", code="no_specialist_profile")
    return spec
