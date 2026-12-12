from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Notification

router = APIRouter(tags=["health"])


@router.get("/health/live")
def live() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/ready")
def ready(db: Session = Depends(get_db)) -> JSONResponse:
    try:
        db.execute(text("SELECT 1"))
        revision = db.scalar(text("SELECT version_num FROM alembic_version"))
    except Exception:  # noqa: BLE001
        return JSONResponse(status_code=503, content={"status": "unavailable", "database": "error"})
    pending = db.scalar(select(func.count()).select_from(Notification).where(Notification.status == "pending")) or 0
    failed = db.scalar(select(func.count()).select_from(Notification).where(Notification.status == "failed")) or 0
    return JSONResponse(
        content={
            "status": "ok",
            "database": "ok",
            "migration": revision,
            "notifications": {"pending": int(pending), "failed": int(failed)},
        }
    )
