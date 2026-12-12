from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, current_user, get_auth
from app.core.config import get_settings
from app.core.rate_limit import enforce, rate_limit
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.domain.errors import AuthenticationError
from app.models import Specialist, User, UserSession
from app.schemas.auth import LoginRequest, PasswordChange, ProfileUpdate, RegisterRequest, SessionOut, UserOut
from app.schemas.common import Message
from app.services import audit
from app.services import auth as auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def user_out(db: Session, user: User) -> UserOut:
    specialist_id = None
    if user.role == "specialist":
        specialist_id = db.scalar(select(Specialist.id).where(Specialist.user_id == user.id))
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        role=user.role,
        specialist_id=specialist_id,
    )


def _set_session_cookies(response: Response, token: str, session: UserSession) -> None:
    s = get_settings()
    max_age = s.session_ttl_hours * 3600
    response.set_cookie(
        s.session_cookie_name,
        token,
        max_age=max_age,
        httponly=True,
        secure=s.cookie_secure,
        samesite=s.cookie_samesite,
        path="/",
    )
    # Readable by the frontend so it can echo the value in the X-CSRF-Token header.
    response.set_cookie(
        s.csrf_cookie_name,
        session.csrf_token,
        max_age=max_age,
        httponly=False,
        secure=s.cookie_secure,
        samesite=s.cookie_samesite,
        path="/",
    )


def _clear_session_cookies(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(s.session_cookie_name, path="/", secure=s.cookie_secure, samesite=s.cookie_samesite)
    response.delete_cookie(s.csrf_cookie_name, path="/", secure=s.cookie_secure, samesite=s.cookie_samesite)


@router.post(
    "/register",
    response_model=SessionOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("register", 5, 600))],
)
def register(payload: RegisterRequest, response: Response, db: Session = Depends(get_db)) -> SessionOut:
    user = auth_service.register_customer(
        db, email=payload.email, password=payload.password, full_name=payload.full_name, phone=payload.phone
    )
    token, session = auth_service.start_session(db, user)
    _set_session_cookies(response, token, session)
    return SessionOut(user=user_out(db, user), csrf_token=session.csrf_token)


@router.post("/login", response_model=SessionOut, dependencies=[Depends(rate_limit("login-ip", 20, 300))])
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)) -> SessionOut:
    # Additional per-account limit against password guessing from many IPs is handled by
    # the per-IP limiter plus this per-email bucket.
    enforce(request, "login-email", 8, 300, extra_key=auth_service.normalize_email(payload.email))
    user = auth_service.authenticate(db, payload.email, payload.password)
    token, session = auth_service.start_session(db, user)
    _set_session_cookies(response, token, session)
    return SessionOut(user=user_out(db, user), csrf_token=session.csrf_token)


@router.post("/logout", response_model=Message)
def logout(response: Response, auth: AuthContext = Depends(get_auth), db: Session = Depends(get_db)) -> Message:
    if auth.session is not None:
        auth_service.end_session(db, auth.session)
    _clear_session_cookies(response)
    return Message(message="Signed out.")


@router.get("/me", response_model=SessionOut)
def me(auth: AuthContext = Depends(get_auth), db: Session = Depends(get_db)) -> SessionOut:
    if auth.user is None or auth.session is None:
        raise AuthenticationError("Not signed in.")
    return SessionOut(user=user_out(db, auth.user), csrf_token=auth.session.csrf_token)


@router.patch("/me", response_model=UserOut)
def update_me(payload: ProfileUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)) -> UserOut:
    data = payload.model_dump(exclude_unset=True)
    if data.get("full_name"):
        user.full_name = data["full_name"].strip()
    if "phone" in data:
        user.phone = data["phone"] or None
    audit.record(db, actor=user, action="user.profile_updated", entity_type="user", entity_id=user.id)
    db.commit()
    return user_out(db, user)


@router.post("/password", response_model=SessionOut, dependencies=[Depends(rate_limit("password", 5, 300))])
def change_password(
    payload: PasswordChange,
    response: Response,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> SessionOut:
    """Change the password, revoke every session of this user and start a fresh one."""
    if not verify_password(payload.current_password, user.password_hash):
        raise AuthenticationError("Current password is incorrect.", code="invalid_credentials")
    user.password_hash = hash_password(payload.new_password)
    auth_service.revoke_all_sessions(db, user)
    audit.record(db, actor=user, action="user.password_changed", entity_type="user", entity_id=user.id)
    db.commit()
    token, session = auth_service.start_session(db, user)
    _set_session_cookies(response, token, session)
    return SessionOut(user=user_out(db, user), csrf_token=session.csrf_token)
