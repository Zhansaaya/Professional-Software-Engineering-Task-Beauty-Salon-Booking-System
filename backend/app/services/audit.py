from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditEvent, User


def record(
    db: Session,
    *,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_id: object,
    details: dict[str, Any] | None = None,
) -> None:
    """Add an audit event to the current transaction (committed together with the change)."""
    db.add(
        AuditEvent(
            actor_user_id=actor.id if actor else None,
            actor_role=actor.role if actor else "anonymous",
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id),
            details=details or {},
        )
    )
